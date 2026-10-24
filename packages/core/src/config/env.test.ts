import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { envDeTeste } from './env.fixture.ts'
import {
  arquivoDeAmbiente,
  carregarEnv,
  carregarEnvApi,
  conferirEnv,
  ehAmbienteDeDesenvolvimento,
  EnvInvalidoError,
  lerSegredoTurnstile,
  modoDoAmbiente,
  REF_DESENVOLVIMENTO,
  segredosPresentes,
} from './env.ts'

const estadoDe = (fonte: Record<string, string | undefined>, nome: string) =>
  conferirEnv(fonte).find((v) => v.nome === nome)?.estado

describe('conferirEnv', () => {
  test('aceita um ambiente completo e bem formado', () => {
    expect(conferirEnv(envDeTeste()).every((v) => v.estado === 'ok')).toBe(true)
  })

  test('marca como em branco a variável ausente, vazia ou só com espaços', () => {
    expect(estadoDe({ ...envDeTeste(), SUPABASE_SECRET_KEY: undefined }, 'SUPABASE_SECRET_KEY')).toBe('em_branco')
    expect(estadoDe({ ...envDeTeste(), SUPABASE_SECRET_KEY: '' }, 'SUPABASE_SECRET_KEY')).toBe('em_branco')
    expect(estadoDe({ ...envDeTeste(), SUPABASE_DB_PASSWORD: '   ' }, 'SUPABASE_DB_PASSWORD')).toBe('em_branco')
  })

  test.each([
    ['SUPABASE_PROJECT_REF', 'ABCDEFGHIJ0123456789'],
    ['SUPABASE_PROJECT_REF', 'curto'],
    ['SUPABASE_URL', 'http://abcdefghij0123456789.supabase.co'],
    ['SUPABASE_PUBLISHABLE_KEY', ['eyJhbGciOiJIUzI1NiJ9', 'chave-legada-anon'].join('.')],
    ['SUPABASE_SECRET_KEY', envDeTeste().SUPABASE_PUBLISHABLE_KEY],
    ['SUPABASE_DB_PASSWORD', 'senha com espaco'],
    ['SUPABASE_ACCESS_TOKEN', 'token-sem-prefixo'],
    ['APP_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64')],
    ['APP_ENCRYPTION_KEY', `v1:${Buffer.alloc(31, 7).toString('base64')}`],
    ['CPF_HMAC_PEPPER', Buffer.alloc(16, 9).toString('base64')],
  ])('recusa %s com formato errado', (nome, valor) => {
    expect(estadoDe({ ...envDeTeste(), [nome]: valor }, nome)).toBe('formato_invalido')
  })

  test('recusa a URL de outro projeto, mesmo bem formada', () => {
    const fonte = { ...envDeTeste(), SUPABASE_URL: 'https://zzzzzzzzzz9999999999.supabase.co' }
    const url = conferirEnv(fonte).find((v) => v.nome === 'SUPABASE_URL')
    expect(url).toMatchObject({ estado: 'formato_invalido', dica: 'não corresponde ao SUPABASE_PROJECT_REF' })
  })

  test('aceita o chaveiro com duas versões e recusa versão repetida', () => {
    const k1 = Buffer.alloc(32, 1).toString('base64')
    const k2 = Buffer.alloc(32, 2).toString('base64')
    expect(estadoDe({ ...envDeTeste(), APP_ENCRYPTION_KEY: `v1:${k1},v2:${k2}` }, 'APP_ENCRYPTION_KEY')).toBe('ok')
    expect(estadoDe({ ...envDeTeste(), APP_ENCRYPTION_KEY: `v1:${k1},v1:${k2}` }, 'APP_ENCRYPTION_KEY')).toBe(
      'formato_invalido',
    )
  })

  test('nunca devolve o valor de uma variável, nem quando o formato está errado', () => {
    const fonte = { ...envDeTeste(), SUPABASE_SECRET_KEY: 'VALOR-SECRETO-COM-FORMATO-ERRADO' }
    const saida = JSON.stringify(conferirEnv(fonte))
    for (const valor of Object.values(fonte)) expect(saida).not.toContain(valor)
  })
})

describe('carregarEnv', () => {
  test('devolve as variáveis quando está tudo certo', () => {
    expect(carregarEnv(envDeTeste())).toEqual(envDeTeste())
  })

  test('lança erro com os nomes do que falta, sem os valores', () => {
    const fonte = { ...envDeTeste(), SUPABASE_SECRET_KEY: 'VALOR-SECRETO-COM-FORMATO-ERRADO', SUPABASE_DB_PASSWORD: '' }
    let erro: unknown
    try {
      carregarEnv(fonte)
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(EnvInvalidoError)
    const { message, variaveis } = erro as EnvInvalidoError
    expect(variaveis).toEqual(['SUPABASE_SECRET_KEY', 'SUPABASE_DB_PASSWORD'])
    expect(message).toContain('SUPABASE_SECRET_KEY')
    expect(message).not.toContain('VALOR-SECRETO-COM-FORMATO-ERRADO')
  })
})

/** Monta em tempo de execução: nada com cara de credencial fica escrito no repositório. */
const segredoTurnstileDeProducao = () => ['0x4', 'A'.repeat(7), 'TURNSTILE-DE-TESTE-05'].join('')
const TURNSTILE_TESTE = '1x0000000000000000000000000000000AA'

describe('TURNSTILE_SECRET_KEY', () => {
  test('não é exigida pelos comandos de hoje (fase 0), só por quem valida o Turnstile', () => {
    expect(conferirEnv(envDeTeste()).some((v) => v.nome === 'TURNSTILE_SECRET_KEY')).toBe(false)
    expect(estadoNaFase2({ ...envDeTeste() })).toBe('em_branco')
    expect(estadoNaFase2({ ...envDeTeste(), TURNSTILE_SECRET_KEY: 'sem-formato' })).toBe('formato_invalido')
    expect(estadoNaFase2({ ...envDeTeste(), TURNSTILE_SECRET_KEY: segredoTurnstileDeProducao() })).toBe('ok')
    expect(estadoNaFase2({ ...envDeTeste(), TURNSTILE_SECRET_KEY: TURNSTILE_TESTE })).toBe('ok')
  })

  test('lerSegredoTurnstile devolve o segredo ou lança com o nome, nunca com o valor', () => {
    expect(lerSegredoTurnstile({ TURNSTILE_SECRET_KEY: TURNSTILE_TESTE })).toBe(TURNSTILE_TESTE)
    expect(() => lerSegredoTurnstile({})).toThrow(EnvInvalidoError)
    expect(() => lerSegredoTurnstile({ TURNSTILE_SECRET_KEY: 'VALOR-SECRETO-ERRADO' })).toThrow(
      /^(?!.*VALOR-SECRETO-ERRADO).*TURNSTILE_SECRET_KEY/,
    )
  })

  test('é varrida como segredo, menos as chaves de teste da Cloudflare, que são públicas', () => {
    const real = segredosPresentes({ TURNSTILE_SECRET_KEY: segredoTurnstileDeProducao() })
    expect(real).toEqual([{ nome: 'TURNSTILE_SECRET_KEY', trechos: [segredoTurnstileDeProducao()] }])
    expect(segredosPresentes({ TURNSTILE_SECRET_KEY: TURNSTILE_TESTE })).toEqual([])
  })
})

const estadoNaFase2 = (fonte: Record<string, string | undefined>) =>
  conferirEnv(fonte, 2).find((v) => v.nome === 'TURNSTILE_SECRET_KEY')?.estado

/** Pilha local da Supabase (CI): URL de loopback e as chaves padrão da CLI local, sem ref, senha nem token. */
function envLocal(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const { SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, APP_ENCRYPTION_KEY, CPF_HMAC_PEPPER } = envDeTeste()
  return {
    BALY_MODO: 'local',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    APP_ENCRYPTION_KEY,
    CPF_HMAC_PEPPER,
    ...extra,
  }
}

describe('modo do ambiente e carregarEnvApi', () => {
  test('sem BALY_MODO o modo é remoto; valor desconhecido é recusado', () => {
    expect(modoDoAmbiente({})).toBe('remoto')
    expect(modoDoAmbiente({ BALY_MODO: 'local' })).toBe('local')
    expect(() => modoDoAmbiente({ BALY_MODO: 'producao' })).toThrow(EnvInvalidoError)
  })

  test('no modo remoto, a API exige o ref casado com a URL, mas não a senha do banco nem o token', () => {
    const semAdministracao = { ...envDeTeste(), SUPABASE_DB_PASSWORD: undefined, SUPABASE_ACCESS_TOKEN: undefined }
    const env = carregarEnvApi(semAdministracao)
    expect(env).toMatchObject({ modo: 'remoto', ref: envDeTeste().SUPABASE_PROJECT_REF })
    expect(env.SUPABASE_URL).toBe(envDeTeste().SUPABASE_URL)
    expect(() => carregarEnvApi({ ...semAdministracao, SUPABASE_PROJECT_REF: 'zzzzzzzzzz9999999999' })).toThrow(
      EnvInvalidoError,
    )
  })

  test('no modo local, aceita a pilha local sem ref, senha nem token', () => {
    const env = carregarEnvApi(envLocal())
    expect(env).toMatchObject({ modo: 'local', ref: null, SUPABASE_URL: 'http://127.0.0.1:54321' })
    expect(carregarEnvApi(envLocal({ SUPABASE_URL: 'http://localhost:54321' })).modo).toBe('local')
    expect(carregarEnvApi(envLocal({ SUPABASE_URL: 'http://[::1]:54321' })).modo).toBe('local')
  })

  test.each([
    'https://abcdefghij0123456789.supabase.co',
    'http://10.0.0.5:54321',
    'http://127.0.0.1.evil.test:54321',
    'http://localhost@evil.test:54321',
    'http://127.0.0.1:54321/rest/v1',
    'ftp://127.0.0.1:54321',
  ])('o modo local recusa a URL %s, que não é de loopback', (url) => {
    expect(() => carregarEnvApi(envLocal({ SUPABASE_URL: url }))).toThrow(EnvInvalidoError)
  })

  test('o modo local também exige as chaves e o chaveiro', () => {
    expect(() => carregarEnvApi(envLocal({ SUPABASE_SECRET_KEY: undefined }))).toThrow(EnvInvalidoError)
  })

  test('os comandos que usam o projeto remoto (banco, Supabase CLI) recusam o modo local', () => {
    expect(() => carregarEnv({ ...envDeTeste(), BALY_MODO: 'local' })).toThrow(/BALY_MODO=local/)
  })

  test('desenvolvimento = pilha local ou o BalySummer; qualquer outro projeto não é', () => {
    expect(ehAmbienteDeDesenvolvimento({ modo: 'local', ref: null })).toBe(true)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'remoto', ref: REF_DESENVOLVIMENTO })).toBe(true)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'remoto', ref: 'abcdefghij0123456789' })).toBe(false)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'remoto', ref: null })).toBe(false)
  })
})

describe('arquivoDeAmbiente', () => {
  const raiz = resolve('/projeto')

  test('sem BALY_ENV_FILE, usa o .env.local da raiz e o arquivo é opcional', () => {
    expect(arquivoDeAmbiente(raiz, {})).toEqual({ caminho: resolve(raiz, '.env.local'), explicito: false })
  })

  test('com BALY_ENV_FILE absoluto, usa esse arquivo e ele passa a ser obrigatório', () => {
    const fora = resolve('/segredos/baly.env')
    expect(arquivoDeAmbiente(raiz, { BALY_ENV_FILE: fora })).toEqual({ caminho: fora, explicito: true })
  })

  test('recusa BALY_ENV_FILE relativo, que dependeria da pasta onde o comando roda', () => {
    expect(() => arquivoDeAmbiente(raiz, { BALY_ENV_FILE: 'baly.env' })).toThrow(/caminho absoluto/)
  })

  test('trata BALY_ENV_FILE vazio como ausente', () => {
    expect(arquivoDeAmbiente(raiz, { BALY_ENV_FILE: '  ' }).explicito).toBe(false)
  })
})
