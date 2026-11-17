import { describe, expect, test } from 'vitest'
import { etapasRestantes } from './linhaDoTempo.ts'

describe('etapas que faltam no envio do brinde', () => {
  test('esperando o endereço e o celular (S-12: disponivel; aguardando_endereco é o nome antigo): o caminho inteiro', () => {
    const tudo = ['solicitado', 'aprovado', 'separado', 'enviado', 'entregue']
    expect(etapasRestantes('aguardando_endereco')).toEqual(tudo)
    expect(etapasRestantes('disponivel')).toEqual(tudo)
  })

  test('a partir do status atual', () => {
    expect(etapasRestantes('solicitado')).toEqual(['aprovado', 'separado', 'enviado', 'entregue'])
    expect(etapasRestantes('enviado')).toEqual(['entregue'])
  })

  test('entregue, não entregue (9.11, sem reenvio), cancelado ou status desconhecido: nada por vir', () => {
    expect(etapasRestantes('entregue')).toEqual([])
    expect(etapasRestantes('nao_entregue')).toEqual([])
    expect(etapasRestantes('cancelado')).toEqual([])
    expect(etapasRestantes('qualquer')).toEqual([])
  })
})
