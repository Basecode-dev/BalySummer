import { describe, expect, test } from 'vitest'
import { etapasRestantes } from './linhaDoTempo.ts'

describe('etapas que faltam no envio do brinde', () => {
  test('esperando o endereço: o caminho inteiro está por vir', () => {
    expect(etapasRestantes('aguardando_endereco')).toEqual([
      'solicitado',
      'aprovado',
      'separado',
      'enviado',
      'entregue',
    ])
  })

  test('a partir do status atual', () => {
    expect(etapasRestantes('solicitado')).toEqual(['aprovado', 'separado', 'enviado', 'entregue'])
    expect(etapasRestantes('enviado')).toEqual(['entregue'])
  })

  test('entregue, cancelado ou status desconhecido: nada por vir', () => {
    expect(etapasRestantes('entregue')).toEqual([])
    expect(etapasRestantes('cancelado')).toEqual([])
    expect(etapasRestantes('qualquer')).toEqual([])
  })
})
