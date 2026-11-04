import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import { ambienteDoNext, prepararAmbiente, SITE_KEY_DE_TESTE, VARIAVEIS_DO_SITE } from './ambiente.ts'

/**
 * O ambiente do Next no `scripts/dev.ts` por lista de permissão, com um arquivo de ambiente **fictício** (nada do
 * `.env.local` de verdade) e um processo filho de verdade: o que não é do site não chega lá.
 */

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')
const CHAVE = Buffer.alloc(32, 7).toString('base64')

const DO_SITE = {
  SUPABASE_PROJECT_REF: REF_DESENVOLVIMENTO,
  SUPABASE_URL: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ficticia0000',
  SUPABASE_SECRET_KEY: 'sb_secret_ficticia000000',
  APP_ENCRYPTION_KEY: `v1:${CHAVE}`,
  CPF_HMAC_PEPPER: CHAVE,
  SIGNALS_HMAC_KEY: CHAVE,
  TURNSTILE_SECRET_KEY: `1x${'0'.repeat(31)}AA`,
}

/** Do arquivo, mas fora do site: nunca chegam ao Next. */
const FORA_DO_SITE = {
  SUPABASE_DB_PASSWORD: 'senha-ficticia',
  SUPABASE_ACCESS_TOKEN: 'sbp_ficticio0000000',
  BALY_DB_URL: 'postgresql://ficticio@127.0.0.1:5432/x',
  GITHUB_TOKEN: 'x',
  NEXT_PUBLIC_VAZOU: 'x',
  NODE_OPTIONS: '--require ./nao-existe.js',
}

let pasta: string

function arquivo(nome: string, variaveis: Record<string, string>): string {
  const caminho = join(pasta, nome)
  writeFileSync(
    caminho,
    Object.entries(variaveis)
      .map(([n, v]) => `${n}=${v}`)
      .join('\n') + '\n',
  )
  return caminho
}

/** O terminal de quem roda: só o sistema de verdade (PATH, SystemRoot…), sem nenhuma variável do site. */
function terminal(extras: Record<string, string>): Record<string, string | undefined> {
  const doSite = new Set<string>([...VARIAVEIS_DO_SITE, 'BALY_ENV_FILE'])
  const base = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !doSite.has(nome.toUpperCase())))
  return { ...base, ...extras }
}

/** Roda um Node filho com o ambiente montado e devolve os nomes que ele recebeu (e a URL do Supabase). */
function noFilho(env: NodeJS.ProcessEnv): { nomes: string[]; url: string | undefined } {
  const r = spawnSync(
    process.execPath,
    ['-e', 'process.stdout.write(JSON.stringify({ nomes: Object.keys(process.env), url: process.env.SUPABASE_URL }))'],
    { env, encoding: 'utf8' },
  )
  expect(r.status).toBe(0)
  return JSON.parse(r.stdout) as { nomes: string[]; url: string | undefined }
}

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'baly-web-ambiente-'))
})

afterAll(() => {
  rmSync(pasta, { recursive: true, force: true })
})

describe('processo filho do Next (arquivo fictício)', () => {
  test('só as variáveis do site chegam; tokens, senha do banco e NEXT_PUBLIC_ desconhecida não', () => {
    const caminho = arquivo('dev.env', { ...DO_SITE, ...FORA_DO_SITE })
    const preparo = prepararAmbiente(
      terminal({ BALY_ENV_FILE: caminho, GITHUB_TOKEN: 'do-terminal', NPM_TOKEN: 'x', NODE_OPTIONS: '--no-warnings' }),
      RAIZ,
      true,
    )
    if (!preparo.ok) throw new Error(preparo.mensagem)

    const filho = noFilho(preparo.env)
    const nomes = new Set(filho.nomes.map((n) => n.toUpperCase()))
    for (const nome of [...Object.keys(FORA_DO_SITE), 'NPM_TOKEN', 'BALY_ENV_FILE']) expect(nomes).not.toContain(nome)
    for (const nome of [...Object.keys(DO_SITE), 'NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'NEXT_TELEMETRY_DISABLED']) {
      expect(nomes).toContain(nome)
    }
    expect(filho.url).toBe(DO_SITE.SUPABASE_URL)
    // O mínimo do sistema continua (sem ele o Node e o Next não rodam).
    expect(nomes).toContain('PATH')
  })

  test('pilha local do CI (BALY_MODO=local): as variáveis da pilha passam', () => {
    const caminho = arquivo('local.env', {
      BALY_MODO: 'local',
      BALY_API_URL: 'http://127.0.0.1:54321',
      BALY_PUBLISHABLE_KEY: 'chave-publica-ficticia',
      BALY_SECRET_KEY: 'chave-secreta-ficticia',
      APP_ENCRYPTION_KEY: DO_SITE.APP_ENCRYPTION_KEY,
      CPF_HMAC_PEPPER: CHAVE,
      GITHUB_TOKEN: 'x',
    })
    const preparo = prepararAmbiente(terminal({ BALY_ENV_FILE: caminho }), RAIZ, true)
    if (!preparo.ok) throw new Error(preparo.mensagem)
    expect(Object.keys(preparo.env)).toEqual(expect.arrayContaining(['BALY_MODO', 'BALY_API_URL', 'BALY_SECRET_KEY']))
    expect(preparo.env).not.toHaveProperty('GITHUB_TOKEN')
  })
})

describe('travas e mensagens (sem valores)', () => {
  test('projeto que não é o de desenvolvimento → recusa', () => {
    const outro = 'abcdefghijklmnopqrst'
    const caminho = arquivo('outro.env', {
      ...DO_SITE,
      SUPABASE_PROJECT_REF: outro,
      SUPABASE_URL: `https://${outro}.supabase.co`,
    })
    const preparo = prepararAmbiente(terminal({ BALY_ENV_FILE: caminho }), RAIZ, true)
    expect(preparo).toEqual({ ok: false, mensagem: expect.stringMatching(/^ambiente_nao_permitido/) as unknown })
  })

  test('variável inválida → só o nome, nunca o valor', () => {
    const caminho = arquivo('invalido.env', { ...DO_SITE, SUPABASE_SECRET_KEY: 'valor-secreto-invalido' })
    const preparo = prepararAmbiente(terminal({ BALY_ENV_FILE: caminho }), RAIZ, true)
    expect(preparo).toEqual({ ok: false, mensagem: 'variáveis ausentes ou inválidas: SUPABASE_SECRET_KEY' })
  })

  test('BALY_ENV_FILE relativo ou arquivo que não existe → recusa', () => {
    expect(prepararAmbiente(terminal({ BALY_ENV_FILE: 'dev.env' }), RAIZ, true)).toMatchObject({ ok: false })
    expect(prepararAmbiente(terminal({ BALY_ENV_FILE: join(pasta, 'nao-existe.env') }), RAIZ, true)).toMatchObject({
      ok: false,
      mensagem: expect.stringMatching(/^Não foi possível ler o arquivo de ambiente/) as unknown,
    })
  })

  test('typegen: o arquivo nem é aberto, e nada do site vem dele', () => {
    const preparo = prepararAmbiente(terminal({ BALY_ENV_FILE: join(pasta, 'nao-existe.env') }), RAIZ, false)
    if (!preparo.ok) throw new Error(preparo.mensagem)
    expect(preparo.env).not.toHaveProperty('SUPABASE_SECRET_KEY')
  })
})

describe('ambienteDoNext', () => {
  test('o terminal vale mais que o arquivo (como o process.loadEnvFile)', () => {
    const env = ambienteDoNext(
      { SUPABASE_URL: 'do-terminal' },
      { SUPABASE_URL: 'do-arquivo', TURNSTILE_HOSTNAMES: 'a' },
    )
    expect(env).toMatchObject({ SUPABASE_URL: 'do-terminal', TURNSTILE_HOSTNAMES: 'a' })
  })

  test('sem chave pública do Turnstile, a de teste; com ela, a do arquivo', () => {
    expect(ambienteDoNext({}, {}).NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBe(SITE_KEY_DE_TESTE)
    expect(ambienteDoNext({}, { NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAA' }).NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBe(
      '0x4AAA',
    )
  })

  test('do sistema, sem caixa (Windows: Path, SystemRoot); o arquivo não traz variável de sistema', () => {
    const env = ambienteDoNext({ Path: 'C:\\bin', SystemRoot: 'C:\\Windows', npm_config_token: 'x' }, { PATH: 'mal' })
    expect(env).toEqual({
      Path: 'C:\\bin',
      SystemRoot: 'C:\\Windows',
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: SITE_KEY_DE_TESTE,
    })
  })
})
