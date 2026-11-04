import { describe, expect, test } from 'vitest'
import {
  agruparCatalogo,
  filtrarCatalogo,
  itensDoEnvio,
  limitarQuantidade,
  linhaDoProduto,
  somarItens,
} from './catalogo.ts'
import type { Produto } from './catalogo.ts'

// Amostra com a forma do Anexo I (migração `regulamento_oficial`), fora de ordem de propósito.
const ANEXO: Produto[] = [
  { sku: 'kids_limao_200', nome: 'Baly Kids Limão', embalagem: '200 ml', pontos: 3, ordem: 502 },
  { sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', pontos: 3, ordem: 102 },
  { sku: 'trad_250', nome: 'Baly Tradicional', embalagem: '250 ml', pontos: 3, ordem: 101 },
  { sku: 'trop_2l', nome: 'Baly Tropical', embalagem: '2 L', pontos: 1, ordem: 106 },
  { sku: 'maca_verde_sa_250', nome: 'Baly Maçã Verde Sem Açúcar', embalagem: '250 ml', pontos: 2, ordem: 208 },
  { sku: 'pro_banana_250', nome: 'Baly Pro Banana', embalagem: '250 ml', pontos: 2, ordem: 303 },
  { sku: 'free_trad_473', nome: 'Baly Free Tradicional', embalagem: '473 ml', pontos: 2, ordem: 401 },
  { sku: 'kids_sabores_200', nome: 'Baly Kids (demais sabores)', embalagem: '200 ml', pontos: 2, ordem: 501 },
]

describe('linha de cada produto (Anexo I)', () => {
  test.each([
    ['Baly Tradicional', 'tradicionais'],
    ['Baly Abacaxi com Hortelã', 'tradicionais'],
    ['Baly Tradicional Sem Açúcar', 'sem_acucar'],
    ['Baly Zero Açúcar', 'sem_acucar'],
    ['Baly Pro Tropical', 'pro'],
    ['Baly Free Maçã Verde', 'free'],
    ['Baly Kids (demais sabores)', 'kids'],
    ['Baly Kids Limão', 'kids'],
  ])('%s → %s', (nome, linha) => {
    expect(linhaDoProduto(nome)).toBe(linha)
  })
})

describe('agrupar por linha, sabor e embalagem', () => {
  test('linhas na ordem do Anexo, sabores e embalagens na ordem do catálogo', () => {
    const linhas = agruparCatalogo(ANEXO)
    expect(linhas.map((l) => l.id)).toEqual(['tradicionais', 'sem_acucar', 'pro', 'free', 'kids'])
    const tradicionais = linhas[0]
    expect(tradicionais?.sabores.map((s) => s.nome)).toEqual(['Baly Tradicional', 'Baly Tropical'])
    expect(tradicionais?.sabores[0]?.produtos.map((p) => p.embalagem)).toEqual(['250 ml', '473 ml'])
    expect(linhas.at(-1)?.sabores.map((s) => s.nome)).toEqual(['Baly Kids (demais sabores)', 'Baly Kids Limão'])
  })

  test('nenhum produto se perde nem se repete', () => {
    const skus = agruparCatalogo(ANEXO).flatMap((l) => l.sabores.flatMap((s) => s.produtos.map((p) => p.sku)))
    expect(skus.sort()).toEqual(ANEXO.map((p) => p.sku).sort())
  })

  test('catálogo provisório do dev (ordem 1 a 9) também agrupa', () => {
    const linhas = agruparCatalogo([
      { sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', pontos: 1, ordem: 1 },
      { sku: 'zero', nome: 'Baly Zero Açúcar', embalagem: '473 ml', pontos: 1, ordem: 7 },
      { sku: 'kids', nome: 'Baly Kids', embalagem: '200 ml', pontos: 1, ordem: 8 },
    ])
    expect(linhas.map((l) => l.id)).toEqual(['tradicionais', 'sem_acucar', 'kids'])
  })

  test('catálogo vazio → nenhuma linha', () => {
    expect(agruparCatalogo([])).toEqual([])
  })
})

describe('busca', () => {
  const linhas = agruparCatalogo(ANEXO)
  const skus = (busca: string) =>
    filtrarCatalogo(linhas, busca).flatMap((l) => l.sabores.flatMap((s) => s.produtos.map((p) => p.sku)))

  test('sem acento e sem caixa: "maca" acha "Maçã"', () => {
    expect(skus('maca')).toEqual(['maca_verde_sa_250'])
  })

  test('todas as palavras, em nome, embalagem ou linha', () => {
    expect(skus('tradicional 250')).toEqual(['trad_250'])
    expect(skus('sem acucar')).toEqual(['maca_verde_sa_250'])
    expect(skus('KIDS')).toEqual(['kids_sabores_200', 'kids_limao_200'])
  })

  test('busca vazia mostra tudo; sem resultado, nenhuma linha', () => {
    expect(skus('   ')).toHaveLength(ANEXO.length)
    expect(filtrarCatalogo(linhas, 'cerveja')).toEqual([])
  })
})

describe('itens do envio e soma de referência', () => {
  test('só os marcados, na ordem do catálogo, com a quantidade limitada a 0..99', () => {
    expect(itensDoEnvio(ANEXO, { trad_473: 2, trop_2l: 0, kids_limao_200: 150, trad_250: 1 })).toEqual([
      { sku: 'trad_250', qtd: 1 },
      { sku: 'trad_473', qtd: 2 },
      { sku: 'kids_limao_200', qtd: 99 },
    ])
  })

  test('SKU que não está no catálogo não vai no envio', () => {
    expect(itensDoEnvio(ANEXO, { inventado: 3 })).toEqual([])
  })

  test('unidades e pontos (pontos × quantidade)', () => {
    expect(somarItens(ANEXO, { trad_473: 2, trop_2l: 3, pro_banana_250: 1 })).toEqual({ unidades: 6, pontos: 11 })
  })

  test.each([
    [-3, 0],
    [2.7, 2],
    [120, 99],
    [Number.NaN, 0],
  ])('limitar %s → %s', (qtd, esperado) => {
    expect(limitarQuantidade(qtd)).toBe(esperado)
  })
})
