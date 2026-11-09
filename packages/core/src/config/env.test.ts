import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { envDeTeste } from './env.fixture.ts'
import {
  API_LOCAL_PADRAO,
  arquivoDeAmbiente,
  carregarEnv,
  carregarEnvApi,
  conferirEnv,
  ehAmbienteDeDesenvolvimento,
  EnvInvalidoError,
  lerChaveSinais,
  lerConfigSmtp,
  lerHostnamesTurnstile,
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

describe('TURNSTILE_HOSTNAMES (P-034): hosts do site aceitos no token, opcional', () => {
  test('ausente ou vazia → lista vazia (não confere: dev e CI usam o segredo de teste)', () => {
    expect(lerHostnamesTurnstile({})).toEqual([])
    expect(lerHostnamesTurnstile({ TURNSTILE_HOSTNAMES: '  ' })).toEqual([])
  })

  test('lista separada por vírgula, com espaços e maiúsculas normalizados', () => {
    expect(lerHostnamesTurnstile({ TURNSTILE_HOSTNAMES: 'VaideBaly.com.br, www.vaidebaly.com.br ,localhost' })).toEqual(
      ['vaidebaly.com.br', 'www.vaidebaly.com.br', 'localhost'],
    )
  })

  test.each(['https://vaidebaly.com.br', 'vaidebaly.com.br:443', '*.vaidebaly.com.br', 'vaidebaly.com.br/x', 'a,,b'])(
    'formato inválido (%s) → EnvInvalidoError com o nome, nunca com o valor',
    (valor) => {
      let erro: unknown
      try {
        lerHostnamesTurnstile({ TURNSTILE_HOSTNAMES: valor })
      } catch (e) {
        erro = e
      }
      expect(erro).toBeInstanceOf(EnvInvalidoError)
      expect((erro as EnvInvalidoError).variaveis).toEqual(['TURNSTILE_HOSTNAMES'])
      expect((erro as Error).message).not.toContain(valor)
    },
  )
})

const estadoNaFase2 = (fonte: Record<string, string | undefined>) =>
  conferirEnv(fonte, 2).find((v) => v.nome === 'TURNSTILE_SECRET_KEY')?.estado

/** HMAC dos sinais e contadores (P-028): chave gerada localmente, como o chaveiro e o pepper da Fase 0. */
describe('SIGNALS_HMAC_KEY', () => {
  const chave = () => Buffer.alloc(32, 5).toString('base64')
  const estado = (fonte: Record<string, string | undefined>) =>
    conferirEnv(fonte, 2).find((v) => v.nome === 'SIGNALS_HMAC_KEY')

  test('não é exigida pelos comandos de hoje (fase 0); na fase 2 é uma chave gerada de 32 bytes', () => {
    expect(conferirEnv(envDeTeste()).some((v) => v.nome === 'SIGNALS_HMAC_KEY')).toBe(false)
    expect(estado(envDeTeste())).toEqual({ nome: 'SIGNALS_HMAC_KEY', origem: 'gerada', estado: 'em_branco' })
    expect(estado({ ...envDeTeste(), SIGNALS_HMAC_KEY: 'curta' })?.estado).toBe('formato_invalido')
    expect(estado({ ...envDeTeste(), SIGNALS_HMAC_KEY: chave() })?.estado).toBe('ok')
  })

  test('lerChaveSinais devolve a chave ou lança com o nome, nunca com o valor', () => {
    expect(lerChaveSinais({ SIGNALS_HMAC_KEY: chave() })).toBe(chave())
    expect(() => lerChaveSinais({})).toThrow(EnvInvalidoError)
    expect(() => lerChaveSinais({ SIGNALS_HMAC_KEY: 'VALOR-SECRETO-ERRADO' })).toThrow(
      /^(?!.*VALOR-SECRETO-ERRADO).*SIGNALS_HMAC_KEY/,
    )
  })

  test('é varrida como segredo', () => {
    expect(segredosPresentes({ SIGNALS_HMAC_KEY: chave() })).toEqual([{ nome: 'SIGNALS_HMAC_KEY', trechos: [chave()] }])
  })
})

/**
 * Pilha local da Supabase (CI), com as variáveis da frente M e do job `integracao`: `BALY_API_URL`,
 * `BALY_PUBLISHABLE_KEY` e `BALY_SECRET_KEY` (as chaves padrão da pilha descartável), sem ref, senha nem token.
 */
function envLocal(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const { APP_ENCRYPTION_KEY, CPF_HMAC_PEPPER } = envDeTeste()
  return {
    BALY_MODO: 'local',
    BALY_API_URL: 'http://127.0.0.1:54321',
    BALY_PUBLISHABLE_KEY: ['sb', 'publishable', 'PILHA-LOCAL'].join('_'),
    BALY_SECRET_KEY: ['sb', 'secret', 'PILHA-LOCAL'].join('_'),
    APP_ENCRYPTION_KEY,
    CPF_HMAC_PEPPER,
    ...extra,
  }
}

describe('modo do ambiente e carregarEnvApi', () => {
  test('sem BALY_MODO o projeto é o ligado; só "local" é aceito (como modoLocal() da CLI)', () => {
    expect(modoDoAmbiente({})).toBe('ligado')
    expect(modoDoAmbiente({ BALY_MODO: ' ' })).toBe('ligado')
    expect(modoDoAmbiente({ BALY_MODO: 'local' })).toBe('local')
    for (const valor of ['producao', 'remoto', 'LOCAL']) {
      expect(() => modoDoAmbiente({ BALY_MODO: valor })).toThrow('BALY_MODO só aceita o valor "local".')
    }
  })

  test('ligado: exige o ref casado com a URL, mas não a senha do banco nem o token', () => {
    const semAdministracao = { ...envDeTeste(), SUPABASE_DB_PASSWORD: undefined, SUPABASE_ACCESS_TOKEN: undefined }
    const env = carregarEnvApi(semAdministracao)
    expect(env).toMatchObject({ modo: 'ligado', ref: envDeTeste().SUPABASE_PROJECT_REF })
    expect(env.SUPABASE_URL).toBe(envDeTeste().SUPABASE_URL)
    expect(() => carregarEnvApi({ ...semAdministracao, SUPABASE_PROJECT_REF: 'zzzzzzzzzz9999999999' })).toThrow(
      EnvInvalidoError,
    )
  })

  test('local: usa BALY_API_URL e as chaves BALY_*, sem ref, senha, token nem as SUPABASE_*', () => {
    const env = carregarEnvApi(envLocal())
    expect(env).toMatchObject({
      modo: 'local',
      ref: null,
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: envLocal().BALY_PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: envLocal().BALY_SECRET_KEY,
    })
    // As SUPABASE_* do dev, se estiverem no ambiente, não entram: a pilha local nunca fala com o projeto ligado.
    expect(carregarEnvApi({ ...envDeTeste(), ...envLocal() }).SUPABASE_URL).toBe('http://127.0.0.1:54321')
  })

  test('local: BALY_API_URL vazia = pilha padrão; barra final e localhost/::1 aceitos', () => {
    expect(carregarEnvApi(envLocal({ BALY_API_URL: undefined })).SUPABASE_URL).toBe(API_LOCAL_PADRAO)
    expect(carregarEnvApi(envLocal({ BALY_API_URL: 'http://localhost:54321/' })).SUPABASE_URL).toBe(
      'http://localhost:54321',
    )
    expect(carregarEnvApi(envLocal({ BALY_API_URL: 'http://[::1]:54321' })).modo).toBe('local')
  })

  test.each([
    'https://abcdefghij0123456789.supabase.co',
    'http://10.0.0.5:54321',
    'http://127.0.0.1.evil.test:54321',
    'http://localhost@evil.test:54321',
    'http://127.0.0.1:54321/rest/v1',
    'ftp://127.0.0.1:54321',
  ])('local: recusa BALY_API_URL %s, que não é de loopback', (url) => {
    expect(() => carregarEnvApi(envLocal({ BALY_API_URL: url }))).toThrow(EnvInvalidoError)
  })

  test('local: exige as duas chaves da pilha e o chaveiro, e diz quais faltam (só os nomes)', () => {
    let erro: unknown
    try {
      carregarEnvApi(envLocal({ BALY_SECRET_KEY: undefined, BALY_PUBLISHABLE_KEY: ' ', CPF_HMAC_PEPPER: 'x' }))
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(EnvInvalidoError)
    expect((erro as EnvInvalidoError).variaveis).toEqual(['CPF_HMAC_PEPPER', 'BALY_PUBLISHABLE_KEY', 'BALY_SECRET_KEY'])
  })

  test('os comandos que usam o projeto ligado (banco, Supabase CLI) recusam o modo local', () => {
    expect(() => carregarEnv({ ...envDeTeste(), BALY_MODO: 'local' })).toThrow(/BALY_MODO=local/)
  })

  test('desenvolvimento = pilha local ou o BalySummer; qualquer outro projeto não é', () => {
    expect(ehAmbienteDeDesenvolvimento({ modo: 'local', ref: null })).toBe(true)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'ligado', ref: REF_DESENVOLVIMENTO })).toBe(true)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'ligado', ref: 'abcdefghij0123456789' })).toBe(false)
    expect(ehAmbienteDeDesenvolvimento({ modo: 'ligado', ref: null })).toBe(false)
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

describe('SMTP do e-mail do resgate (resgate_confirmado): os nomes do SMTP do Auth', () => {
  const SMTP = {
    SMTP_USER: 'resend',
    SMTP_PASS: 're_ChaveFicticia_123456789',
    SMTP_ADMIN_EMAIL: 'naoresponda@baly.test',
    SMTP_SENDER_NAME: 'Baly Energia Boa Sempre Volta',
  }

  test('nenhuma das quatro → ausente (dev e testes: nada é enviado)', () => {
    expect(lerConfigSmtp({})).toEqual({ estado: 'ausente' })
    expect(lerConfigSmtp({ SMTP_USER: '  ' })).toEqual({ estado: 'ausente' })
  })

  test('as quatro → o SMTP da Resend (08/11), porta 587', () => {
    expect(lerConfigSmtp(SMTP)).toEqual({
      estado: 'ok',
      config: {
        provedor: 'resend',
        host: 'smtp.resend.com',
        porta: 587,
        usuario: SMTP.SMTP_USER,
        senha: SMTP.SMTP_PASS,
        remetente: SMTP.SMTP_ADMIN_EMAIL,
        remetenteNome: SMTP.SMTP_SENDER_NAME,
      },
    })
  })

  test('pela metade ou fora do formato → invalido, só com os nomes (nunca os valores)', () => {
    const metade = lerConfigSmtp({ SMTP_USER: SMTP.SMTP_USER, SMTP_PASS: SMTP.SMTP_PASS })
    expect(metade).toEqual({ estado: 'invalido', variaveis: ['SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME'] })
    const errado = lerConfigSmtp({ ...SMTP, SMTP_SENDER_NAME: 'Baly <x@y>', SMTP_ADMIN_EMAIL: 'a@b.c\r\nBcc: z@w' })
    expect(errado).toEqual({ estado: 'invalido', variaveis: ['SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME'] })
    expect(JSON.stringify(errado)).not.toContain(SMTP.SMTP_PASS)
  })

  test('o usuário é sempre resend e a senha, uma chave da Resend (re_…): a conta e a senha de app do relay antigo não passam', () => {
    expect(lerConfigSmtp({ ...SMTP, SMTP_USER: 'relay@baly.test' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_USER'],
    })
    expect(lerConfigSmtp({ ...SMTP, SMTP_PASS: 'senha-de-app-ficticia' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_PASS'],
    })
  })

  test('a chave da Resend é segredo (varredura de vazamento); o resto não', () => {
    expect(segredosPresentes(SMTP)).toEqual([{ nome: 'SMTP_PASS', trechos: [SMTP.SMTP_PASS] }])
  })

  // 09/11: o Google como SMTP principal e a Resend de reserva; `SMTP_PROVEDOR` escolhe, e as do Google têm `_GOOGLE`.
  const GOOGLE = {
    SMTP_PROVEDOR: 'google',
    SMTP_HOST_GOOGLE: 'smtp-relay.gmail.com',
    SMTP_USER_GOOGLE: 'nao-responda@baly.test',
    SMTP_PASS_GOOGLE: 'abcdefghijklmnop',
    SMTP_ADMIN_EMAIL_GOOGLE: 'nao-responda@baly.test',
    SMTP_SENDER_NAME: 'Baly Energia Boa Sempre Volta',
  }

  test('SMTP_PROVEDOR vazia ou resend → a Resend, como antes', () => {
    const resend = { ...SMTP, ...GOOGLE, SMTP_PROVEDOR: 'resend' }
    expect(lerConfigSmtp(resend)).toEqual(lerConfigSmtp({ ...SMTP, ...GOOGLE, SMTP_PROVEDOR: '' }))
    const lida = lerConfigSmtp(resend)
    expect(lida.estado === 'ok' && [lida.config.provedor, lida.config.host]).toEqual(['resend', 'smtp.resend.com'])
  })

  test('google → as variáveis _GOOGLE, porta 587, com o nome do remetente comum', () => {
    expect(lerConfigSmtp({ ...SMTP, ...GOOGLE })).toEqual({
      estado: 'ok',
      config: {
        provedor: 'google',
        host: 'smtp-relay.gmail.com',
        porta: 587,
        usuario: GOOGLE.SMTP_USER_GOOGLE,
        senha: GOOGLE.SMTP_PASS_GOOGLE,
        remetente: GOOGLE.SMTP_ADMIN_EMAIL_GOOGLE,
        remetenteNome: GOOGLE.SMTP_SENDER_NAME,
      },
    })
    const gmail = lerConfigSmtp({ ...GOOGLE, SMTP_HOST_GOOGLE: 'smtp.gmail.com' })
    expect(gmail.estado === 'ok' && gmail.config.host).toBe('smtp.gmail.com')
  })

  test('google escolhido sem as variáveis dele → invalido com os nomes _GOOGLE (as da Resend não servem)', () => {
    expect(lerConfigSmtp({ ...SMTP, SMTP_PROVEDOR: 'google' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_HOST_GOOGLE', 'SMTP_USER_GOOGLE', 'SMTP_PASS_GOOGLE', 'SMTP_ADMIN_EMAIL_GOOGLE'],
    })
    expect(lerConfigSmtp({ SMTP_PROVEDOR: 'resend' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_USER', 'SMTP_PASS', 'SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME'],
    })
  })

  test('serviço desconhecido, host fora da lista ou senha que não é de app → invalido, sem o valor', () => {
    expect(lerConfigSmtp({ ...GOOGLE, SMTP_PROVEDOR: 'gmail' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_PROVEDOR'],
    })
    expect(lerConfigSmtp({ ...GOOGLE, SMTP_HOST_GOOGLE: 'smtp.resend.com' })).toEqual({
      estado: 'invalido',
      variaveis: ['SMTP_HOST_GOOGLE'],
    })
    // A senha da conta não serve (o Google recusa usuário e senha comuns desde 14/03/2025); com espaços, também não.
    for (const senha of ['Senha@DaConta1', 'abcd efgh ijkl mnop', 'ABCDEFGHIJKLMNOP']) {
      const lida = lerConfigSmtp({ ...GOOGLE, SMTP_PASS_GOOGLE: senha })
      expect(lida).toEqual({ estado: 'invalido', variaveis: ['SMTP_PASS_GOOGLE'] })
      expect(JSON.stringify(lida)).not.toContain(senha)
    }
  })

  test('a senha de app do Google também é segredo (varredura de vazamento)', () => {
    expect(segredosPresentes(GOOGLE)).toEqual([{ nome: 'SMTP_PASS_GOOGLE', trechos: [GOOGLE.SMTP_PASS_GOOGLE] }])
  })
})
