import { describe, expect, test } from 'vitest'
import { hmacCpf, hmacSha256Hex, lerPepper } from './hmac.ts'
import { completarCpf, cpfValido, normalizarCpf } from './cpf.ts'
import { iniciais, mascararCelular, mascararCpf, mascararEmail, nomeAbreviado, primeiroNome } from './mascaras.ts'

describe('CPF: dígitos verificadores (só dados sintéticos)', () => {
  test.each([
    ['123456789', '12345678909'],
    ['111444777', '11144477735'],
    ['000000001', '00000000191'],
  ])('completarCpf(%s) = %s', (base, completo) => {
    expect(completarCpf(base)).toBe(completo)
    expect(cpfValido(completo)).toBe(true)
  })

  test('aceita com ou sem máscara', () => {
    expect(cpfValido('123.456.789-09')).toBe(true)
    expect(normalizarCpf(' 123.456.789-09 ')).toBe('12345678909')
    expect(normalizarCpf('12345678909')).toBe('12345678909')
  })

  test.each([
    ['DV errado', '12345678900'],
    ['segundo DV errado', '12345678908'],
    ['dígitos repetidos (passam no DV)', '11111111111'],
    ['zeros', '000.000.000-00'],
    ['curto', '1234567890'],
    ['longo', '123456789090'],
    ['letras', '123456789O9'],
    ['máscara estranha', '123-456-789.09'],
    ['vazio', ''],
  ])('recusa %s', (_caso, cpf) => {
    expect(cpfValido(cpf)).toBe(false)
  })
})

describe('HMAC-SHA256', () => {
  test('vetor conhecido (RFC 4231, caso de teste 2)', () => {
    expect(hmacSha256Hex(Buffer.from('Jefe'), 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    )
  })

  test('hmacCpf: 64 hex (o CHECK de cpf_hash), igual com ou sem máscara, muda com o pepper', () => {
    const pepper = lerPepper(Buffer.alloc(32, 9).toString('base64'))
    const outro = lerPepper(Buffer.alloc(32, 8).toString('base64'))
    const hash = hmacCpf(pepper, '12345678909')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hmacCpf(pepper, '123.456.789-09')).toBe(hash)
    expect(hmacCpf(outro, '12345678909')).not.toBe(hash)
    expect(hash).toBe(hmacSha256Hex(pepper, '12345678909'))
  })

  test('hmacCpf recusa CPF inválido e pepper fora de 32 bytes', () => {
    const pepper = lerPepper(Buffer.alloc(32, 9).toString('base64'))
    expect(() => hmacCpf(pepper, '12345678900')).toThrow('cpf_invalido')
    expect(() => lerPepper(Buffer.alloc(16).toString('base64'))).toThrow()
  })
})

describe('máscaras do protótipo (participante e equipe)', () => {
  test('CPF: ***.456.789-**', () => {
    expect(mascararCpf('12345678909')).toBe('***.456.789-**')
    expect(mascararCpf('123.456.789-09')).toBe('***.456.789-**')
    expect(mascararCpf('lixo')).toBe('***.***.***-**')
  })

  test('celular: (11) 9****-4821', () => {
    expect(mascararCelular('11987654821')).toBe('(11) 9****-4821')
    expect(mascararCelular('(11) 98765-4821')).toBe('(11) 9****-4821')
    expect(mascararCelular('1187654821')).toBe('(**) *****-****')
  })

  test('nome abreviado: primeiro nome + inicial do último sobrenome ("Carlos M.")', () => {
    expect(nomeAbreviado('Carlos Eduardo Moreira')).toBe('Carlos M.')
    expect(nomeAbreviado('Ana Ribeiro')).toBe('Ana R.')
    expect(nomeAbreviado('  maria   da   silva ')).toBe('maria S.')
    expect(nomeAbreviado('Ana')).toBe('Ana')
    expect(nomeAbreviado('   ')).toBe('')
  })

  test('e-mail: só a primeira letra e o domínio ("a***@teste.local")', () => {
    expect(mascararEmail('ana.souza@teste.local')).toBe('a***@teste.local')
    expect(mascararEmail('A@Exemplo.com')).toBe('a***@exemplo.com')
    expect(mascararEmail('sem-arroba')).toBe('***')
  })

  test('primeiro nome e iniciais do cabeçalho (conta resumo)', () => {
    expect(primeiroNome('  Carlos Eduardo Moreira ')).toBe('Carlos')
    expect(iniciais('Carlos Eduardo Moreira')).toBe('CM')
    expect(iniciais('ana ribeiro')).toBe('AR')
    expect(iniciais('Ana')).toBe('A')
    expect(iniciais('   ')).toBe('')
  })
})
