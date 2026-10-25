import { afterEach, describe, expect, test, vi } from 'vitest'
import { emailCanonico } from './email.ts'
import {
  esquemaCelular,
  esquemaCodigo,
  esquemaCpf,
  esquemaEmail,
  esquemaNascimento,
  esquemaNome,
  esquemaSenha,
  hojeEmSaoPaulo,
  nascidoAte,
  ufDoCelular,
} from './esquemas.ts'

const erroDe = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? null : (r.error?.issues[0]?.message ?? '?')

afterEach(() => {
  vi.useRealTimers()
})

describe('S01-V1: esquemas da conta (os mesmos que a tela usa para pré-validar)', () => {
  test('CPF: DV, dígitos repetidos, máscara aceita e saída só com dígitos', () => {
    expect(esquemaCpf.parse('123.456.789-09')).toBe('12345678909')
    expect(erroDe(esquemaCpf.safeParse('12345678900'))).toBe('cpf_invalido')
    expect(erroDe(esquemaCpf.safeParse('111.111.111-11'))).toBe('cpf_invalido')
    expect(erroDe(esquemaCpf.safeParse(12345678909))).toBe('cpf_invalido')
  })

  test('nascimento no fuso de SP: 18 anos hoje passa, amanhã não; data impossível ou futura é inválida', () => {
    vi.useFakeTimers()
    // 01:30 UTC de 25/10 ainda é 24/10 em São Paulo: "hoje" é o dia de SP, não o de UTC.
    vi.setSystemTime(new Date('2026-10-25T01:30:00Z'))
    expect(hojeEmSaoPaulo()).toBe('2026-10-24')
    expect(nascidoAte(18)).toBe('2008-10-24')
    const esquema = esquemaNascimento()
    expect(esquema.safeParse('2008-10-24').success).toBe(true)
    expect(erroDe(esquema.safeParse('2008-10-25'))).toBe('menor_de_idade')
    expect(erroDe(esquema.safeParse('2001-02-29'))).toBe('nascimento_invalido')
    expect(erroDe(esquema.safeParse('24/10/2008'))).toBe('nascimento_invalido')
    expect(erroDe(esquema.safeParse('2027-01-01'))).toBe('nascimento_invalido')
    expect(erroDe(esquema.safeParse('1899-12-31'))).toBe('nascimento_invalido')
  })

  test('29 de fevereiro: completa a idade em 28/02 nos anos sem 29 (como o Postgres)', () => {
    expect(nascidoAte(18, '2028-02-29')).toBe('2010-02-28')
    expect(nascidoAte(18, '2026-03-01')).toBe('2008-03-01')
  })

  test('celular (opcional): 11 dígitos, DDD que existe e 9 na frente; máscara aceita; UF pelo DDD', () => {
    expect(esquemaCelular.parse('(11) 98765-4821')).toBe('11987654821')
    expect(erroDe(esquemaCelular.safeParse('20987654821'))).toBe('celular_invalido')
    expect(erroDe(esquemaCelular.safeParse('1187654821'))).toBe('celular_invalido')
    expect(erroDe(esquemaCelular.safeParse('11887654821'))).toBe('celular_invalido')
    expect(ufDoCelular('11987654821')).toBe('SP')
    expect(ufDoCelular('61987654821')).toBe('DF')
    expect(ufDoCelular('99987654821')).toBe('MA')
  })

  test('senha: 8 a 72 bytes, com letras e números', () => {
    expect(esquemaSenha.safeParse('senha123').success).toBe(true)
    for (const fraca of ['abc12', 'somenteletras', '12345678', 'á'.repeat(36) + '1']) {
      expect(erroDe(esquemaSenha.safeParse(fraca))).toBe('senha_fraca')
    }
  })

  test('nome: nome e sobrenome, sem dígitos', () => {
    expect(esquemaNome.parse('  Ana   Souza ')).toBe('Ana Souza')
    expect(esquemaNome.parse("Maria D'Ávila-Neto")).toBe("Maria D'Ávila-Neto")
    for (const ruim of ['Ana', 'Ana 2', 'A', '<script> x'])
      expect(erroDe(esquemaNome.safeParse(ruim))).toBe('nome_invalido')
  })

  test('e-mail em minúsculas e sem espaços; canônico para os contadores (sem +sufixo, sem pontos no Gmail)', () => {
    expect(esquemaEmail.parse('  Ana@Teste.Local ')).toBe('ana@teste.local')
    expect(erroDe(esquemaEmail.safeParse('sem-arroba'))).toBe('email_invalido')
    expect(erroDe(esquemaEmail.safeParse(`${'a'.repeat(250)}@x.co`))).toBe('email_invalido')
    expect(emailCanonico('a.n.a+promo@gmail.com')).toBe('ana@gmail.com')
    expect(emailCanonico('ana+x@googlemail.com')).toBe('ana@gmail.com')
    expect(emailCanonico('a.na+x@teste.local')).toBe('a.na@teste.local')
  })

  test('código: exatamente 10 dígitos', () => {
    expect(esquemaCodigo.safeParse('0123456789').success).toBe(true)
    for (const ruim of ['123456789', '12345678901', '12345abcde']) {
      expect(erroDe(esquemaCodigo.safeParse(ruim))).toBe('codigo_incompleto')
    }
  })
})
