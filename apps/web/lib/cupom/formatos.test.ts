import { describe, expect, test } from 'vitest'
import { comPontoFinal, contagem, formatarData, formatarDataHora, formatarDia } from './formatos.ts'

describe('datas no fuso de São Paulo', () => {
  test('data e data com hora', () => {
    expect(formatarData('2026-11-10T13:00:00Z')).toBe('10/11/2026')
    expect(formatarDataHora('2026-11-10T13:00:00Z')).toBe('10/11/2026, 10:00')
  })

  test('virada do dia em UTC ainda é o dia anterior em São Paulo', () => {
    expect(formatarData('2026-11-11T02:00:00Z')).toBe('10/11/2026')
  })

  test('dia sem fuso e textos inválidos', () => {
    expect(formatarDia('1990-05-10')).toBe('10/05/1990')
    expect(formatarDia('10/05/1990')).toBe('')
    expect(formatarData('não é data')).toBe('')
  })
})

describe('textos', () => {
  test('singular e plural pelo número', () => {
    expect(contagem(1, '1 item', '{n} itens')).toBe('1 item')
    expect(contagem(0, '1 item', '{n} itens')).toBe('0 itens')
    expect(contagem(1200, '1 item', '{n} itens')).toBe('1.200 itens')
  })

  test('motivo com um ponto final só', () => {
    expect(comPontoFinal('Foto ilegível: envie uma nova foto.')).toBe('Foto ilegível: envie uma nova foto.')
    expect(comPontoFinal('Itens não conferem')).toBe('Itens não conferem.')
  })
})
