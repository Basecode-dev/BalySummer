import { describe, expect, test } from 'vitest'
import { interpretarProdutos } from './produtos.ts'

const limao = { sku: 'limao', nome: 'Baly Limão', embalagem: '473 ml', pontos: 2, acelerador: true, ativo: true }

describe('interpretarProdutos', () => {
  test('aceita a lista no formato esperado', () => {
    expect(interpretarProdutos([limao])).toEqual([limao])
  })

  test('descarta campos que a API não deveria mandar', () => {
    expect(interpretarProdutos([{ ...limao, qtd_alerta: 12 }])).toEqual([limao])
  })

  test.each([
    ['pontos como texto', [{ ...limao, pontos: '2' }]],
    ['pontos zerados', [{ ...limao, pontos: 0 }]],
    ['produto sem SKU', [{ ...limao, sku: undefined }]],
    ['resposta que não é lista', { erro: 'x' }],
    ['resposta nula', null],
  ])('recusa %s', (_caso, resposta) => {
    expect(() => interpretarProdutos(resposta)).toThrow()
  })
})
