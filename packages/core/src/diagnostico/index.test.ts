import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '../config/env.ts'
import { envDeTeste } from '../config/env.fixture.ts'
import type { DependenciasDeRede } from './index.ts'
import { executarDiagnostico } from './index.ts'

const USER_AGENT = 'pnpm/11.28.2 npm/? node/v24.15.0 win32 x64'
const projetoSaudavel = { region: 'sa-east-1', status: 'ACTIVE_HEALTHY', database: { postgres_engine: '17' } }

const redeSaudavel: DependenciasDeRede = {
  buscar: () => Promise.resolve(Response.json(projetoSaudavel)),
  testarChaveSecreta: () => Promise.resolve(null),
}

let raiz: string
beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'baly-diagnostico-'))
})
afterEach(async () => {
  await rm(raiz, { recursive: true, force: true })
})

const diagnosticar = (env: Record<string, string | undefined>, rede: DependenciasDeRede) =>
  executarDiagnostico({ raiz, env, versaoNode: '24.15.0', userAgent: USER_AGENT, rede })

describe('executarDiagnostico', () => {
  test('com o .env.local em branco: aponta cada variável e não faz nenhuma chamada de rede', async () => {
    let chamadas = 0
    const rede: DependenciasDeRede = {
      buscar: () => {
        chamadas++
        return Promise.resolve(Response.json({}))
      },
      testarChaveSecreta: () => {
        chamadas++
        return Promise.resolve(null)
      },
    }

    const resultado = await diagnosticar({}, rede)

    expect(resultado.ok).toBe(false)
    expect(chamadas).toBe(0)
    const variaveis = resultado.verificacoes.filter((v) => v.id.startsWith('env:'))
    expect(variaveis).toHaveLength(8)
    expect(variaveis.every((v) => v.estado === 'falha')).toBe(true)
    expect(resultado.verificacoes.find((v) => v.id === 'supabase-conexao')?.estado).toBe('aviso')
  })

  test('com tudo preenchido e a rede respondendo: só falta ligar a CLI ao projeto', async () => {
    const resultado = await diagnosticar(envDeTeste(), redeSaudavel)
    const doSupabase = Object.fromEntries(
      resultado.verificacoes.filter((v) => v.grupo === 'Supabase').map((v) => [v.id, v.estado]),
    )
    expect(doSupabase).toEqual({
      'supabase-publicavel': 'ok',
      'supabase-secreta': 'ok',
      'supabase-token': 'ok',
      'supabase-estado': 'ok',
      'supabase-regiao': 'ok',
      'supabase-postgres': 'ok',
      'supabase-link': 'falha',
    })
  })

  describe('arquivo de ambiente (P-015)', () => {
    let fora: string
    beforeEach(async () => {
      fora = await mkdtemp(join(tmpdir(), 'baly-ambiente-'))
    })
    afterEach(async () => {
      await rm(fora, { recursive: true, force: true })
    })

    const arquivoDe = async (env: Record<string, string | undefined>) =>
      (await diagnosticar(env, redeSaudavel)).verificacoes.find((v) => v.id === 'env-arquivo')

    test('sem BALY_ENV_FILE, confere o .env.local da raiz', async () => {
      expect((await arquivoDe(envDeTeste()))?.estado).toBe('falha')
      await writeFile(join(raiz, '.env.local'), '')
      expect((await arquivoDe(envDeTeste()))?.estado).toBe('ok')
    })

    test('numa worktree (sem .env.local), aceita o arquivo indicado em BALY_ENV_FILE', async () => {
      const caminho = join(fora, 'baly.env')
      await writeFile(caminho, '')
      const verificacao = await arquivoDe({ ...envDeTeste(), BALY_ENV_FILE: caminho })
      expect(verificacao).toMatchObject({ estado: 'ok', titulo: 'Arquivo indicado em BALY_ENV_FILE existe' })
    })

    test('BALY_ENV_FILE indicado e ausente é falha, mesmo com um .env.local na raiz', async () => {
      await writeFile(join(raiz, '.env.local'), '')
      const caminho = join(fora, 'nao-existe.env')
      const resultado = await diagnosticar({ ...envDeTeste(), BALY_ENV_FILE: caminho }, redeSaudavel)
      const verificacao = resultado.verificacoes.find((v) => v.id === 'env-arquivo')
      expect(verificacao?.estado).toBe('falha')
      expect(verificacao?.detalhe).toContain('BALY_ENV_FILE')
      // O caminho pode trazer o nome do usuário da máquina: não aparece no resultado. (Comparado ao texto, não ao
      // JSON: no Windows, o JSON dobra as barras e esconderia o vazamento.)
      const textos = resultado.verificacoes.map((v) => `${v.titulo} ${v.detalhe ?? ''}`).join('\n')
      expect(textos).not.toContain(fora)
      expect(textos).not.toContain('nao-existe.env')
      // Uma pasta no lugar do arquivo também não serve.
      expect((await arquivoDe({ ...envDeTeste(), BALY_ENV_FILE: fora }))?.estado).toBe('falha')
    })

    test('BALY_ENV_FILE relativo é falha, sem lançar', async () => {
      const verificacao = await arquivoDe({ ...envDeTeste(), BALY_ENV_FILE: 'baly.env' })
      expect(verificacao?.estado).toBe('falha')
      expect(verificacao?.detalhe).toContain('caminho absoluto')
    })
  })

  describe('Supabase CLI ligada (P-050)', () => {
    const ref = envDeTeste().SUPABASE_PROJECT_REF
    // O ref do arquivo de ambiente não aparece no resultado (último teste deste arquivo): fora do dev, um marcador.
    const comando = 'pnpm supabase link --project-ref <SUPABASE_PROJECT_REF>'
    const pooler = `postgresql://postgres.${ref}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`
    const temp = () => join(raiz, 'supabase', '.temp')
    const estadoDoLink = async (env: Record<string, string | undefined> = envDeTeste()) =>
      (await diagnosticar(env, redeSaudavel)).verificacoes.find((v) => v.id === 'supabase-link')

    test('com o projeto do dev, o comando já traz o ref dele (está no código, REF_DESENVOLVIMENTO)', async () => {
      const doDev = {
        ...envDeTeste(),
        SUPABASE_PROJECT_REF: REF_DESENVOLVIMENTO,
        SUPABASE_URL: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
      }
      const link = await estadoDoLink(doDev)
      expect(link?.estado).toBe('falha')
      expect(link?.detalhe).toContain(`pnpm supabase link --project-ref ${REF_DESENVOLVIMENTO}`)
    })

    test('reconhece a CLI ligada ao projeto certo e recusa a ligada a outro', async () => {
      await mkdir(temp(), { recursive: true })
      await writeFile(join(temp(), 'pooler-url'), `${pooler}\n`)

      await writeFile(join(temp(), 'project-ref'), `${ref}\n`)
      const ligada = await estadoDoLink()
      expect(ligada?.estado).toBe('ok')
      expect(ligada?.detalhe).toBeUndefined()

      await writeFile(join(temp(), 'project-ref'), 'zzzzzzzzzz9999999999')
      const deOutroProjeto = await estadoDoLink()
      expect(deOutroProjeto?.estado).toBe('falha')
      expect(deOutroProjeto?.detalhe).toContain('outro projeto')
      expect(deOutroProjeto?.detalhe).toContain(comando)
    })

    test('sem a supabase/.temp, diz o comando com o ref do projeto', async () => {
      const link = await estadoDoLink()
      expect(link?.estado).toBe('falha')
      expect(link?.detalhe).toContain(comando)
      expect(link?.detalhe).not.toContain('checkout principal')
    })

    test('numa worktree (o .git é um arquivo), oferece também copiar a pasta do checkout principal', async () => {
      await writeFile(join(raiz, '.git'), 'gitdir: ../principal/.git/worktrees/agente\n')
      const link = await estadoDoLink()
      expect(link?.estado).toBe('falha')
      expect(link?.detalhe).toContain(comando)
      expect(link?.detalhe).toContain('`supabase/.temp`')
      expect(link?.detalhe).toContain('checkout principal')
    })

    test('ligada ao projeto certo, mas sem o pooler-url que banco testar e a matriz leem: falha', async () => {
      await mkdir(temp(), { recursive: true })
      await writeFile(join(temp(), 'project-ref'), ref)
      const semPooler = await estadoDoLink()
      expect(semPooler?.estado).toBe('falha')
      expect(semPooler?.detalhe).toContain('pooler-url')
      expect(semPooler?.detalhe).toContain(comando)

      await writeFile(join(temp(), 'pooler-url'), 'não é uma URL')
      expect((await estadoDoLink())?.estado).toBe('falha')

      // O endereço do pooler (host e usuário do banco) nunca aparece no resultado.
      await writeFile(join(temp(), 'project-ref'), 'zzzzzzzzzz9999999999')
      await writeFile(join(temp(), 'pooler-url'), pooler)
      expect(JSON.stringify(await estadoDoLink())).not.toContain('pooler.supabase.com')
    })
  })

  test('o .mcp.json precisa estar restrito ao projeto do .env.local', async () => {
    const estadoDoMcp = async () =>
      (await diagnosticar(envDeTeste(), redeSaudavel)).verificacoes.find((v) => v.id === 'mcp')?.estado
    const mcp = (url: string) => JSON.stringify({ mcpServers: { supabase: { type: 'http', url } } })

    expect(await estadoDoMcp()).toBe('aviso')

    const ref = envDeTeste().SUPABASE_PROJECT_REF
    await writeFile(join(raiz, '.mcp.json'), mcp(`https://mcp.supabase.com/mcp?project_ref=${ref}`))
    expect(await estadoDoMcp()).toBe('ok')

    await writeFile(join(raiz, '.mcp.json'), mcp('https://mcp.supabase.com/mcp'))
    expect(await estadoDoMcp()).toBe('falha')

    await writeFile(join(raiz, '.mcp.json'), mcp('https://mcp.supabase.com/mcp?project_ref=zzzzzzzzzz9999999999'))
    expect(await estadoDoMcp()).toBe('falha')
  })

  test.each([
    ['rede saudável', redeSaudavel],
    [
      'chaves recusadas',
      {
        buscar: () => Promise.resolve(Response.json({ message: 'Invalid API key' }, { status: 401 })),
        testarChaveSecreta: () => Promise.resolve(401),
      },
    ],
    [
      'sem rede',
      {
        buscar: () => Promise.reject(new TypeError('fetch failed')),
        testarChaveSecreta: () => Promise.reject(new Error('rede')),
      },
    ],
  ] satisfies [string, DependenciasDeRede][])(
    'nenhum valor do .env.local aparece no resultado (%s)',
    async (_nome, rede) => {
      const env = envDeTeste()
      const saida = JSON.stringify(await diagnosticar(env, rede))
      // O ref do projeto não é segredo, mas também não precisa aparecer; os demais nunca podem.
      for (const valor of Object.values(env)) expect(saida).not.toContain(valor)
    },
  )
})
