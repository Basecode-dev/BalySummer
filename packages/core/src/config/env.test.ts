import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { envDeTeste } from './env.fixture.ts'
import { arquivoDeAmbiente, carregarEnv, conferirEnv, EnvInvalidoError } from './env.ts'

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
