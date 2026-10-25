import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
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

  test('reconhece a CLI ligada ao projeto certo e recusa a ligada a outro', async () => {
    await mkdir(join(raiz, 'supabase', '.temp'), { recursive: true })
    const estadoDoLink = async () =>
      (await diagnosticar(envDeTeste(), redeSaudavel)).verificacoes.find((v) => v.id === 'supabase-link')

    await writeFile(join(raiz, 'supabase', '.temp', 'project-ref'), `${envDeTeste().SUPABASE_PROJECT_REF}\n`)
    expect((await estadoDoLink())?.estado).toBe('ok')

    await writeFile(join(raiz, 'supabase', '.temp', 'project-ref'), 'zzzzzzzzzz9999999999')
    const deOutroProjeto = await estadoDoLink()
    expect(deOutroProjeto?.estado).toBe('falha')
    expect(deOutroProjeto?.detalhe).toContain('outro projeto')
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
