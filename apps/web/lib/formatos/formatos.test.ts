import { describe, expect, test } from 'vitest'
import { mascararCelular, mascararCpf, mascararData, normalizarCodigo, somenteDigitos } from './mascaras.ts'
import { formatarEspera, instanteDe } from './tempo.ts'

describe('máscaras', () => {
  test('CPF parcial e completo; o que não é número sai; corta em 11', () => {
    expect(mascararCpf('')).toBe('')
    expect(mascararCpf('123')).toBe('123')
    expect(mascararCpf('1234')).toBe('123.4')
    expect(mascararCpf('1234567')).toBe('123.456.7')
    expect(mascararCpf('1234567890')).toBe('123.456.789-0')
    expect(mascararCpf('16769571544')).toBe('167.695.715-44')
    expect(mascararCpf('167.695.715-44999')).toBe('167.695.715-44')
    expect(mascararCpf('a1b6c7')).toBe('167')
  })

  test('data dd/mm/aaaa', () => {
    expect(mascararData('1')).toBe('1')
    expect(mascararData('150')).toBe('15/0')
    expect(mascararData('15031990')).toBe('15/03/1990')
    expect(mascararData('15/03/1990123')).toBe('15/03/1990')
  })

  test('celular (00) 00000-0000', () => {
    expect(mascararCelular('')).toBe('')
    expect(mascararCelular('4')).toBe('(4')
    expect(mascararCelular('489')).toBe('(48) 9')
    expect(mascararCelular('4899999')).toBe('(48) 99999')
    expect(mascararCelular('48999991234')).toBe('(48) 99999-1234')
    expect(mascararCelular('+55 (48) 99999-1234')).toBe('(55) 48999-9912')
  })

  test('código colado com separadores não perde dígito (tira antes de cortar)', () => {
    expect(normalizarCodigo('123 456 7890')).toBe('1234567890')
    expect(normalizarCodigo('123-456-7890-99')).toBe('1234567890')
    expect(normalizarCodigo('abc')).toBe('')
    expect(somenteDigitos('(48) 9')).toBe('489')
  })
})

describe('tempo', () => {
  test('espera em texto curto', () => {
    expect(formatarEspera(0)).toBe('0 s')
    expect(formatarEspera(44.2)).toBe('45 s')
    expect(formatarEspera(60)).toBe('1 min')
    expect(formatarEspera(870)).toBe('14 min 30 s')
    expect(formatarEspera(-5)).toBe('0 s')
  })

  test('instante de um ISO', () => {
    expect(instanteDe('2026-11-05T12:00:00.000Z')).toBe(Date.UTC(2026, 10, 5, 12))
    expect(instanteDe('não é data')).toBeNull()
    expect(instanteDe(null)).toBeNull()
    expect(instanteDe(undefined)).toBeNull()
  })
})
