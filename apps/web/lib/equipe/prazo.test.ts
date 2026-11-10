import { describe, expect, test } from 'vitest'
import { DIAS_CRITICOS, DIAS_DE_ALERTA, prazoDaPostagem, textoDoPrazo } from './prazo.ts'

const DIA = 86_400_000
const CONFIRMADO = Date.parse('2026-11-01T12:00:00.000Z')
const PRAZO = new Date(CONFIRMADO + 30 * DIA).toISOString()
const em = (dias: number) => CONFIRMADO + dias * DIA

describe('barra do prazo de postagem (10/11): 30 dias da confirmação', () => {
  test('verde com folga, amarelo com 7 dias ou menos, vermelho com 3 ou menos, atrasada depois', () => {
    const confirmado = new Date(CONFIRMADO).toISOString()
    expect(prazoDaPostagem('solicitado', confirmado, PRAZO, em(1))).toEqual({ restantes: 29, usado: 3, nivel: 'ok' })
    expect(prazoDaPostagem('aprovado', confirmado, PRAZO, em(30 - DIAS_DE_ALERTA - 0.5))?.nivel).toBe('ok')
    expect(prazoDaPostagem('aprovado', confirmado, PRAZO, em(30 - DIAS_DE_ALERTA))?.nivel).toBe('alerta')
    expect(prazoDaPostagem('separado', confirmado, PRAZO, em(30 - DIAS_CRITICOS))?.nivel).toBe('critico')
    expect(prazoDaPostagem('separado', confirmado, PRAZO, em(29.9))).toMatchObject({ restantes: 1, nivel: 'critico' })
    expect(prazoDaPostagem('solicitado', confirmado, PRAZO, em(32))).toEqual({
      restantes: -2,
      usado: 100,
      nivel: 'atrasado',
    })
  })

  test('só nos estados que dependem da logística; sem prazo, nada', () => {
    for (const status of ['enviado', 'entregue', 'cancelado', 'disponivel', 'aguardando_endereco']) {
      expect(prazoDaPostagem(status, null, PRAZO, em(29))).toBeNull()
    }
    expect(prazoDaPostagem('solicitado', null, null, em(1))).toBeNull()
    expect(prazoDaPostagem('solicitado', null, 'nao-e-data', em(1))).toBeNull()
  })

  test('sem a confirmação (banco antes do aplicar), a barra conta 30 dias antes do prazo', () => {
    expect(prazoDaPostagem('solicitado', null, PRAZO, em(15))).toMatchObject({ restantes: 15, usado: 50 })
  })

  test('texto', () => {
    expect(textoDoPrazo({ restantes: 12, usado: 60, nivel: 'ok' })).toBe('faltam 12 dias')
    expect(textoDoPrazo({ restantes: 1, usado: 97, nivel: 'critico' })).toBe('falta 1 dia')
    expect(textoDoPrazo({ restantes: -1, usado: 100, nivel: 'atrasado' })).toBe('atrasada há 1 dia')
    expect(textoDoPrazo({ restantes: -3, usado: 100, nivel: 'atrasado' })).toBe('atrasada há 3 dias')
  })
})
