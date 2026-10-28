import { describe, expect, test } from 'vitest'
import {
  CABECALHOS_DE_SEGURANCA,
  filtrarSaidaDeErro,
  hostPermitido,
  limparJson,
  normalizarCep,
  origemPermitida,
  tokenConfere,
} from './seguranca.ts'

const PORTA = 4590

// Valores fictícios, montados em tempo de execução para não deixar texto com cara de credencial no repositório (o
// `pnpm cli ataque fase0` varre os arquivos atrás disso).
const JWT = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJhLWZhbHNh'].join('.')
const SECRETA = ['sb', 'secret', 'VALOR-FICTICIO-DE-TESTE-0001'].join('_')
const PUBLICAVEL = ['sb', 'publishable', 'VALOR-FICTICIO-DE-TESTE-0002'].join('_')
const PESSOAL = ['sbp', '0123456789abcdef0123456789abcdef0000test'].join('_')
const TOTP = ['otpauth', '//totp/Baly:teste?secret=JBSWY3DPEHPK3PXP'].join(':')

describe('Host (contra DNS rebinding)', () => {
  test.each(['127.0.0.1:4590', 'localhost:4590'])('aceita %s', (host) => {
    expect(hostPermitido(host, PORTA)).toBe(true)
  })

  test.each([
    undefined,
    '',
    'evil.com:4590',
    'evil.com',
    '127.0.0.1',
    'localhost',
    '127.0.0.1:4591',
    'localhost:4590.evil.com',
    'localhost.evil.com:4590',
    '0.0.0.0:4590',
    '[::1]:4590',
    'LOCALHOST:4590 ',
  ])('recusa %s', (host) => {
    expect(hostPermitido(host, PORTA)).toBe(false)
  })
})

describe('Origin (contra CSRF de outro site)', () => {
  test.each(['http://127.0.0.1:4590', 'http://localhost:4590'])('aceita %s', (origem) => {
    expect(origemPermitida(origem, PORTA)).toBe(true)
  })

  test.each([
    undefined,
    '',
    'null',
    'https://127.0.0.1:4590',
    'http://127.0.0.1:4591',
    'http://evil.com',
    'http://localhost:4590.evil.com',
    'http://127.0.0.1:4590/',
  ])('recusa %s', (origem) => {
    expect(origemPermitida(origem, PORTA)).toBe(false)
  })
})

describe('token da sessão do servidor', () => {
  const esperado = 'b3VybyBlIHByYXRhLCBzw7MgcGFyYSBvIHRlc3Rl'

  test('aceita o token certo', () => {
    expect(tokenConfere(esperado, esperado)).toBe(true)
  })

  test.each([
    ['ausente', undefined],
    ['vazio', ''],
    ['errado, do mesmo tamanho', `${esperado.slice(0, -1)}X`],
    ['mais curto', esperado.slice(1)],
    ['mais longo', `${esperado}A`],
    ['repetido (cabeçalho duplicado)', [esperado, esperado]],
  ] as const)('recusa o token %s', (_rotulo, recebido) => {
    expect(tokenConfere(recebido, esperado)).toBe(false)
  })
})

describe('CEP (a única entrada livre)', () => {
  test.each([
    ['01001000', '01001000'],
    ['01001-000', '01001000'],
  ])('aceita %s', (valor, normalizado) => {
    expect(normalizarCep(valor)).toBe(normalizado)
  })

  test.each([
    undefined,
    null,
    1001000,
    '',
    '0100100',
    '010010000',
    '01001 000',
    '01001--000',
    'abcde-fgh',
    '01001000 --sessao padrao',
    '01001000;calc',
    '--json',
    ' 01001000',
  ])('recusa %s', (valor) => {
    expect(normalizarCep(valor)).toBeNull()
  })
})

describe('filtro da saída de erro', () => {
  test('corta JWT, chaves do Supabase e tokens pessoais', () => {
    const texto = [
      `token ${JWT}`,
      `chave ${SECRETA}`,
      `publicável ${PUBLICAVEL}`,
      `pessoal ${PESSOAL}`,
      `totp ${TOTP}`,
      'url https://x.supabase.co/storage/v1/object/sign/cupons/a.jpg?token=abc',
    ].join('\n')
    const filtrado = filtrarSaidaDeErro(texto)
    for (const proibido of [
      'eyJ',
      'sb_secret_',
      'sb_publishable_',
      'sbp_',
      'otpauth',
      'JBSWY3DP',
      'token=abc',
      '/sign/',
    ]) {
      expect(filtrado).not.toContain(proibido)
    }
  })

  test('corta sequências longas com cara de chave (base64, hex) e CPF completo', () => {
    const filtrado = filtrarSaidaDeErro(
      'chave v1:q83vEjRWeJq83vEjRWeJq83vEjRWeJq83vEjRWeJq80= cpf 123.456.789-09 e 12345678909',
    )
    expect(filtrado).not.toContain('q83vEjRWeJ')
    expect(filtrado).not.toContain('123.456.789-09')
    expect(filtrado).not.toContain('12345678909')
  })

  test('nunca mostra caminhos do Windows nem o arquivo de ambiente', () => {
    const literal = 'C:/Users/fulano/segredos/dev.env'
    const filtrado = filtrarSaidaDeErro(
      'Não foi possível ler C:\\Users\\fulano\\Documents\\Baly\\.env.local nem C:/Users/fulano/segredos/dev.env',
      [literal],
    )
    expect(filtrado).not.toContain('fulano')
    expect(filtrado).not.toContain('.env.local')
    expect(filtrado).not.toContain(literal)
  })

  test('mantém o nome de um arquivo sem caminho e os endereços https (não são segredo)', () => {
    const texto = 'Versionar o .env.local ou o BRIEFING.md; ver https://baly.com.br/regulamento'
    expect(filtrarSaidaDeErro(texto)).toBe(texto)
    expect(limparJson({ evidencia: texto })).toEqual({ evidencia: texto })
  })

  test('corta linhas longas e limita o número de linhas', () => {
    const longa = 'a b '.repeat(400)
    const muitas = Array.from({ length: 200 }, (_, i) => `linha ${String(i)}`).join('\n')
    expect(filtrarSaidaDeErro(longa).length).toBeLessThanOrEqual(300)
    expect(filtrarSaidaDeErro(muitas).split('\n').length).toBeLessThanOrEqual(31)
  })

  test('mantém a mensagem segura da CLI', () => {
    expect(filtrarSaidaDeErro('Comando desconhecido: roteiro 9\n')).toContain('Comando desconhecido: roteiro 9')
  })
})

describe('limpeza do JSON da CLI (segunda barreira)', () => {
  test('troca tokens dentro de textos, em qualquer profundidade, e mantém o resto', () => {
    const json = {
      ok: true,
      persona: { cpf: '***.783.062-**', aparelho: 'd5d45b61-78e5-4ac2-95fb-b989a720cb94' },
      passos: [{ n: 1, evidencia: `vazou ${JWT} e ${SECRETA}` }],
    }
    const limpo = JSON.stringify(limparJson(json))
    expect(limpo).not.toContain('eyJ')
    expect(limpo).not.toContain('sb_secret_')
    expect(limpo).toContain('***.783.062-**')
    expect(limpo).toContain('d5d45b61-78e5-4ac2-95fb-b989a720cb94')
    expect(limpo).toContain('"n":1')
  })
})

describe('cabeçalhos de segurança', () => {
  test('CSP restritiva, sem inline, e os cabeçalhos básicos', () => {
    const csp = CABECALHOS_DE_SEGURANCA['Content-Security-Policy'] ?? ''
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).not.toContain('unsafe-eval')
    expect(CABECALHOS_DE_SEGURANCA['X-Content-Type-Options']).toBe('nosniff')
    expect(CABECALHOS_DE_SEGURANCA['Referrer-Policy']).toBe('no-referrer')
  })
})
