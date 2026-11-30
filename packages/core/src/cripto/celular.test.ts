import { describe, expect, test } from 'vitest'
import { hmacCelular, hmacCpf, hmacSha256Hex, lerPepper } from './hmac.ts'
import { celularDaBusca, pareceCelular } from '../moderacao/esquemas.ts'

/** S-27: o celular da busca da planilha (a normalização) e o HMAC (outro domínio que o do CPF). */
const PEPPER = lerPepper(Buffer.alloc(32, 7).toString('base64'))

describe('celularDaBusca', () => {
  test.each([
    ['48996710238', '48996710238'],
    ['(48) 99671-0238', '48996710238'],
    ['48 99671.0238', '48996710238'],
    ['+55 48 99671-0238', '48996710238'],
    ['5548996710238', '48996710238'],
    // O WhatsApp mostra o celular antigo sem o 9: ganha o 9.
    ['+55 48 9671-0238', '48996710238'],
    ['(48) 9671-0238', '48996710238'],
    // O zero do DDD, os traços Unicode e as marcas invisíveis que o WhatsApp põe em volta do número copiado.
    ['(048) 99671-0238', '48996710238'],
    ['048 99671 0238', '48996710238'],
    ['48 99671\u20110238', '48996710238'],
    ['\u202a+55 48 99671-0238\u202c', '48996710238'],
    ['\u200e(48) 99671-0238', '48996710238'],
  ])('%s → %s', (texto, esperado) => {
    expect(celularDaBusca(texto)).toBe(esperado)
  })

  test.each(['(48) 3333-4444', '12345678901', '0899671023', '48996710238 ramal', '489967102', ''])(
    'fora do formato de celular: %j → null',
    (texto) => {
      expect(celularDaBusca(texto)).toBeNull()
    },
  )

  test('a cara de celular: só dígitos e separadores, de 10 a 13 dígitos (o nome nunca tem dígito)', () => {
    expect(pareceCelular('(48) 99671-0238')).toBe(true)
    expect(pareceCelular('+55 48 9671-0238')).toBe(true)
    expect(pareceCelular('Carlos')).toBe(false)
    expect(pareceCelular('12345')).toBe(false)
    expect(pareceCelular('Ana 48996710238')).toBe(false)
    expect(pareceCelular('\u202a+55 48 99671-0238\u202c')).toBe(true)
  })
})

describe('hmacCelular', () => {
  test('64 hex, o mesmo para o mesmo número; outro número, outro hash', () => {
    const h = hmacCelular(PEPPER, '48996710238')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(hmacCelular(PEPPER, '48996710238')).toBe(h)
    expect(hmacCelular(PEPPER, '48996710239')).not.toBe(h)
  })

  test('outro domínio que o do CPF (que é o HMAC dos dígitos puros): os mesmos dígitos não dão o mesmo hash', () => {
    expect(hmacCelular(PEPPER, '11999999999')).not.toBe(hmacSha256Hex(PEPPER, '11999999999'))
    expect(hmacCpf(PEPPER, '529.982.247-25')).toBe(hmacSha256Hex(PEPPER, '52998224725'))
  })

  test('só os 11 dígitos do cadastro: o resto lança', () => {
    expect(() => hmacCelular(PEPPER, '(48) 99671-0238')).toThrow('celular_invalido')
    expect(() => hmacCelular(PEPPER, '4833334444')).toThrow('celular_invalido')
  })
})
