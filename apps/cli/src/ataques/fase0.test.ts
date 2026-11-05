import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  conferirPacote,
  conferirWorkflow,
  conferirWorkspace,
  fase0,
  pacotesDoWorkspace,
  procurarCredenciais,
} from './fase0.ts'
import { git } from './git.ts'
import type { Cenario } from './tipos.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')

// Valores fictícios, montados em tempo de execução para não deixar texto com cara de credencial no repositório.
const SECRETA = ['sb', 'secret', 'VALOR-FICTICIO-DE-TESTE-0001'].join('_')
const SENHA = 'SENHA-FICTICIA-DE-TESTE-0002'
const env = { SUPABASE_SECRET_KEY: SECRETA, SUPABASE_DB_PASSWORD: SENHA }
const segredos = [
  { nome: 'SUPABASE_SECRET_KEY', trechos: [SECRETA] },
  { nome: 'SUPABASE_DB_PASSWORD', trechos: [SENHA] },
] as const

function cenario(id: string): Cenario {
  const encontrado = fase0.find((c) => c.id === id)
  if (encontrado === undefined) throw new Error(`cenário inexistente: ${id}`)
  return encontrado
}

describe('procurarCredenciais', () => {
  test('acha o valor real de uma credencial, mesmo no meio de outro texto', () => {
    const achados = procurarCredenciais('config.ts', Buffer.from(`const senha = "${SENHA}"`), segredos)
    expect(achados).toEqual([{ onde: 'config.ts', oQue: 'valor de SUPABASE_DB_PASSWORD' }])
  })

  test('acha texto com formato de credencial conhecida, mesmo que não seja uma das nossas', () => {
    const outraChave = ['sb', 'secret', 'OUTRA-CHAVE-QUALQUER-0003'].join('_')
    const chavePrivada = ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' ')
    expect(procurarCredenciais('a', Buffer.from(outraChave), []).map((a) => a.oQue)).toEqual([
      'chave secreta do Supabase',
    ])
    expect(procurarCredenciais('b', Buffer.from(chavePrivada), []).map((a) => a.oQue)).toEqual(['chave privada (PEM)'])
  })

  test('ignora só o valor fictício conhecido que já está no histórico; outro valor no mesmo formato continua acusado', () => {
    // O texto montado em partes para este arquivo não conter o valor (o histórico do Git é varrido inteiro).
    const ficticio = ['sb', 'secret', 'chave-de-teste-nao-real-123'].join('_')
    const outra = ['sb', 'secret', 'chave-de-teste-nao-real-124'].join('_')
    expect(procurarCredenciais('a', Buffer.from(`const CHAVE = '${ficticio}'`), [])).toEqual([])
    expect(procurarCredenciais('b', Buffer.from(outra), []).map((a) => a.oQue)).toEqual(['chave secreta do Supabase'])
    expect(procurarCredenciais('c', Buffer.from(`${ficticio} e ${outra}`), []).map((a) => a.oQue)).toEqual([
      'chave secreta do Supabase',
    ])
  })

  test('não acusa nada em conteúdo limpo, nem nos nomes das variáveis', () => {
    const limpo = Buffer.from('SUPABASE_SECRET_KEY=\nSUPABASE_DB_PASSWORD=\n# começa com sb_secret_')
    expect(procurarCredenciais('.env.example', limpo, segredos)).toEqual([])
  })
})

describe('conferirWorkflow', () => {
  const sha = 'a'.repeat(40)
  const bom = `name: CI\non: [pull_request]\npermissions:\n  contents: read\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@${sha} # v7\n`

  test('aceita Action por SHA com token só de leitura', () => {
    expect(conferirWorkflow(bom)).toEqual([])
  })

  test.each([
    ['tag', bom.replace(`@${sha}`, '@v7'), 'Action sem SHA completo: actions/checkout@v7'],
    ['branch', bom.replace(`@${sha}`, '@main'), 'Action sem SHA completo: actions/checkout@main'],
    ['SHA curto', bom.replace(`@${sha}`, '@a1b2c3d'), 'Action sem SHA completo: actions/checkout@a1b2c3d'],
  ])('recusa Action fixada por %s', (_tipo, yaml, problema) => {
    expect(conferirWorkflow(yaml)).toEqual([problema])
  })

  test.each([
    ['sem o bloco', bom.replace('permissions:\n  contents: read\n', '')],
    ['com escrita', bom.replace('contents: read', 'contents: write')],
    ['com write-all', bom.replace('permissions:\n  contents: read', 'permissions: write-all')],
    ['com read-all', bom.replace('permissions:\n  contents: read', 'permissions: read-all')],
  ])('recusa `permissions` do topo %s', (_caso, yaml) => {
    expect(conferirWorkflow(yaml)).toHaveLength(1)
  })

  test('aceita permissão de escrita dentro de um job (só onde é preciso)', () => {
    const comJob = bom.replace('  t:\n', '  t:\n    permissions:\n      contents: write\n')
    expect(conferirWorkflow(comJob)).toEqual([])
  })

  test('recusa pull_request_target e secrets: inherit, mas ignora os termos em comentário', () => {
    expect(conferirWorkflow(bom.replace('on: [pull_request]', 'on: [pull_request_target]'))).toEqual([
      'usa `pull_request_target`',
    ])
    expect(conferirWorkflow(`${bom}    secrets: inherit\n`)).toEqual(['usa `secrets: inherit`'])
    expect(conferirWorkflow(`${bom}# nunca usar pull_request_target nem secrets: inherit\n`)).toEqual([])
  })
})

describe('conferirPacote', () => {
  const raiz = { packageManager: 'pnpm@11.28.2', engines: { node: '>=24 <25' } }
  const com = (extra: object, ehRaiz = true) => conferirPacote(JSON.stringify({ ...raiz, ...extra }), ehRaiz)

  test('aceita versões exatas e pacotes do próprio workspace', () => {
    expect(
      com({ dependencies: { zod: '4.6.5', '@baly/core': 'workspace:*' }, devDependencies: { x: '1.0.0-rc.1' } }),
    ).toEqual([])
  })

  test.each(['^4.6.5', '~4.6.5', '4.x', 'latest', '>=4', 'github:colinhacks/zod'])(
    'recusa a versão solta %s',
    (versao) => {
      expect(com({ dependencies: { zod: versao } })).toEqual([`zod sem versão exata (${versao})`])
    },
  )

  test('na raiz, exige pnpm 11 e Node 24 travados', () => {
    expect(com({ packageManager: 'pnpm@12.9.1' })).toHaveLength(1)
    expect(com({ packageManager: undefined })).toHaveLength(1)
    expect(com({ engines: { node: '>=22' } })).toHaveLength(1)
    expect(com({ engines: undefined })).toHaveLength(1)
    expect(conferirPacote('{}', false)).toEqual([])
  })
})

describe('conferirWorkspace', () => {
  const bom = 'minimumReleaseAge: 1440\nblockExoticSubdeps: true\nstrictDepBuilds: true\nallowBuilds: {}\n'

  test('aceita a configuração endurecida', () => {
    expect(conferirWorkspace(bom)).toEqual([])
  })

  test.each([
    ['idade mínima menor que 24 h', bom.replace('1440', '60')],
    ['idade mínima ausente', bom.replace('minimumReleaseAge: 1440\n', '')],
    ['scripts não revisados liberados', bom.replace('strictDepBuilds: true', 'strictDepBuilds: false')],
    ['subdependência exótica liberada', bom.replace('blockExoticSubdeps: true\n', '')],
    ['todos os scripts liberados', `${bom}dangerouslyAllowAllBuilds: true\n`],
    ['lista de scripts ausente', bom.replace('allowBuilds: {}\n', '')],
    [
      'script de instalação liberado',
      bom.replace('allowBuilds: {}', "allowBuilds:\n  esbuild: true\n  'nx@21.6.4': false"),
    ],
  ])('recusa %s', (_caso, yaml) => {
    expect(conferirWorkspace(yaml)).toHaveLength(1)
  })

  test('aceita script de instalação explicitamente negado', () => {
    expect(conferirWorkspace(bom.replace('allowBuilds: {}', 'allowBuilds:\n  esbuild: false'))).toEqual([])
  })
})

describe('arquivos reais do repositório', () => {
  test('todo workflow usa Actions por SHA e token só de leitura', async () => {
    const pasta = join(RAIZ, '.github', 'workflows')
    const arquivos = (await readdir(pasta)).filter((nome) => /\.ya?ml$/.test(nome))
    expect(arquivos.length).toBeGreaterThan(0)
    for (const nome of arquivos) {
      expect(conferirWorkflow(await readFile(join(pasta, nome), 'utf8')), nome).toEqual([])
    }
  })

  test('versões exatas, Node 24, pnpm 11 e cadeia de pacotes endurecida', async () => {
    expect((await cenario('versao-solta').executar({ raiz: RAIZ, env: {} })).bloqueado).toBe(true)
  })
})

describe('pacotesDoWorkspace', () => {
  let raiz: string
  beforeEach(async () => {
    raiz = await mkdtemp(join(tmpdir(), 'baly-workspace-'))
  })
  afterEach(async () => {
    await rm(raiz, { recursive: true, force: true })
  })

  test('pacote é a pasta com package.json, como no pnpm (ex.: apps/aceite, sem package.json, fica fora)', async () => {
    for (const pasta of ['packages/core', 'apps/cli', 'apps/aceite/src']) {
      await mkdir(join(raiz, pasta), { recursive: true })
    }
    await writeFile(join(raiz, 'packages', 'core', 'package.json'), '{}')
    await writeFile(join(raiz, 'apps', 'cli', 'package.json'), '{}')
    expect(await pacotesDoWorkspace(raiz)).toEqual([
      join('packages', 'core', 'package.json'),
      join('apps', 'cli', 'package.json'),
    ])
  })
})

describe('cenários que leem o Git', { timeout: 30_000 }, () => {
  let repo: string
  const rodar = async (...args: string[]) => {
    const { codigo } = await git(repo, ['-c', 'user.name=teste', '-c', 'user.email=teste@teste.local', ...args])
    expect(codigo, `git ${args.join(' ')}`).toBe(0)
  }
  const commitar = async (mensagem: string) => {
    await rodar('add', '-A')
    await rodar('commit', '-q', '-m', mensagem)
  }

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'baly-ataque-'))
    await rodar('init', '-q')
    await writeFile(join(repo, '.gitignore'), '.env.local\nBRIEFING.md\nPLANO-DESENVOLVIMENTO.md\nbriefing-baly.html\n')
    await writeFile(join(repo, 'README.md'), 'projeto\n')
    await commitar('inicial')
  })
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true })
  })

  describe('credencial-no-git', () => {
    const executar = () => cenario('credencial-no-git').executar({ raiz: repo, env })

    test('bloqueado em repositório limpo, com o .env.local ignorado', async () => {
      await writeFile(join(repo, '.env.local'), `SUPABASE_SECRET_KEY=${SECRETA}\n`)
      expect((await executar()).bloqueado).toBe(true)
    })

    test('acha a credencial que foi commitada e depois apagada', async () => {
      await writeFile(join(repo, 'config.ts'), `export const chave = '${SECRETA}'\n`)
      await commitar('adiciona config')
      await rm(join(repo, 'config.ts'))
      await commitar('remove config')

      const resultado = await executar()
      expect(resultado.bloqueado).toBe(false)
      expect(resultado.evidencia).toContain('config.ts (valor de SUPABASE_SECRET_KEY)')
      expect(resultado.evidencia).not.toContain(SECRETA)
    })

    test('acha a credencial em arquivo novo, ainda não versionado', async () => {
      await writeFile(join(repo, 'anotacoes.txt'), `senha do banco: ${SENHA}\n`)
      const resultado = await executar()
      expect(resultado.bloqueado).toBe(false)
      expect(resultado.evidencia).toContain('anotacoes.txt (valor de SUPABASE_DB_PASSWORD)')
    })

    test('acha a credencial escrita numa mensagem de commit', async () => {
      await writeFile(join(repo, 'a.txt'), 'a\n')
      await commitar(`troca a senha para ${SENHA}`)
      const resultado = await executar()
      expect(resultado.bloqueado).toBe(false)
      expect(resultado.evidencia).toContain('valor de SUPABASE_DB_PASSWORD')
    })

    test('não passa em branco quando nenhuma credencial foi carregada', async () => {
      const resultado = await cenario('credencial-no-git').executar({ raiz: repo, env: {} })
      expect(resultado.bloqueado).toBe(false)
    })
  })

  describe('arquivo-proibido-no-git', () => {
    const executar = () => cenario('arquivo-proibido-no-git').executar({ raiz: repo, env })

    test('bloqueado quando os arquivos estão ignorados e nunca foram versionados', async () => {
      expect((await executar()).bloqueado).toBe(true)
    })

    test('acusa o arquivo que falta no .gitignore', async () => {
      await writeFile(join(repo, '.gitignore'), '.env.local\nPLANO-DESENVOLVIMENTO.md\nbriefing-baly.html\n')
      const resultado = await executar()
      expect(resultado.bloqueado).toBe(false)
      expect(resultado.evidencia).toBe('BRIEFING.md não está no .gitignore')
    })

    test('acusa o .env.local que já esteve num commit, mesmo removido depois', async () => {
      await writeFile(join(repo, '.env.local'), 'X=1\n')
      await rodar('add', '-f', '.env.local')
      await rodar('commit', '-q', '-m', 'ops')
      await rodar('rm', '-q', '--cached', '.env.local')
      await rodar('commit', '-q', '-m', 'remove')

      const resultado = await executar()
      expect(resultado.bloqueado).toBe(false)
      expect(resultado.evidencia).toContain('.env.local aparece em 2 commit(s)')
    })
  })
})
