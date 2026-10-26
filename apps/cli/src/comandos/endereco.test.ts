import { describe, expect, test } from 'vitest'
import { textoDoCep } from './endereco.ts'

describe('endereco cep: texto legível', () => {
  test('logradouro, bairro, cidade e UF', () => {
    expect(textoDoCep({ logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' })).toBe(
      'Praça da Sé · Sé · São Paulo/SP',
    )
  })

  test('CEP geral da cidade: pede o logradouro e o bairro', () => {
    expect(textoDoCep({ logradouro: '', bairro: '', cidade: 'Campinas', uf: 'SP' })).toBe(
      'CEP geral de Campinas/SP: preencha o logradouro e o bairro.',
    )
  })
})
