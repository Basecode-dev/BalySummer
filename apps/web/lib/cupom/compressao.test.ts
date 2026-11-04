import { describe, expect, test } from 'vitest'
import {
  formatarBytes,
  LADO_MAXIMO,
  limiteDeBytes,
  MAX_BYTES_PADRAO,
  medidasDaTentativa,
  planoDeCompressao,
  QUALIDADES,
  TENTATIVAS,
} from './compressao.ts'

describe('medidas do canvas (lado maior ≤ 2.000 px, nunca o tamanho original de uma foto grande)', () => {
  test('foto de 48 MP (8000 × 6000) cai para 2000 × 1500 na primeira tentativa', () => {
    expect(medidasDaTentativa({ largura: 8000, altura: 6000 })).toEqual({ largura: 2000, altura: 1500 })
  })

  test('retrato: o lado maior é a altura', () => {
    expect(medidasDaTentativa({ largura: 3024, altura: 4032 })).toEqual({ largura: 1500, altura: 2000 })
  })

  test('foto pequena não cresce', () => {
    expect(medidasDaTentativa({ largura: 800, altura: 600 })).toEqual({ largura: 800, altura: 600 })
  })

  test('cada tentativa seguinte encolhe 20%', () => {
    expect(medidasDaTentativa({ largura: 4000, altura: 3000 }, 1)).toEqual({ largura: 1600, altura: 1200 })
    expect(medidasDaTentativa({ largura: 4000, altura: 3000 }, 2)).toEqual({ largura: 1280, altura: 960 })
  })

  test('nunca passa do lado máximo, em nenhuma tentativa', () => {
    for (let t = 0; t < TENTATIVAS; t++) {
      const m = medidasDaTentativa({ largura: 12_345, altura: 999 }, t)
      expect(m).not.toBeNull()
      expect(Math.max(m?.largura ?? 0, m?.altura ?? 0)).toBeLessThanOrEqual(LADO_MAXIMO)
    }
  })

  test('faixa estreita não chega a zero pixel', () => {
    expect(medidasDaTentativa({ largura: 100_000, altura: 1 })).toEqual({ largura: 2000, altura: 1 })
  })

  test.each([
    [0, 100],
    [100, 0],
    [-1, 100],
    [Number.NaN, 100],
    [Number.POSITIVE_INFINITY, 100],
  ])('medidas inválidas (%s × %s) → null', (largura, altura) => {
    expect(medidasDaTentativa({ largura, altura })).toBeNull()
  })

  test('tentativa inválida → null', () => {
    expect(medidasDaTentativa({ largura: 100, altura: 100 }, -1)).toBeNull()
    expect(medidasDaTentativa({ largura: 100, altura: 100 }, 1.5)).toBeNull()
  })
})

describe('plano de compressão', () => {
  test('4 escalas × 3 qualidades, da maior para a menor', () => {
    const plano = planoDeCompressao({ largura: 4000, altura: 3000 })
    expect(plano).toHaveLength(TENTATIVAS * QUALIDADES.length)
    expect(plano[0]).toEqual({ medidas: { largura: 2000, altura: 1500 }, qualidade: 0.85 })
    expect(plano[2]).toEqual({ medidas: { largura: 2000, altura: 1500 }, qualidade: 0.65 })
    expect(plano[3]).toEqual({ medidas: { largura: 1600, altura: 1200 }, qualidade: 0.85 })
  })

  test('imagem inválida → plano vazio (a tela trata como foto corrompida)', () => {
    expect(planoDeCompressao({ largura: 0, altura: 0 })).toEqual([])
  })
})

describe('limite de bytes', () => {
  test('o max_bytes do servidor, nunca acima de 3 MB', () => {
    expect(limiteDeBytes(1_000_000)).toBe(1_000_000)
    expect(limiteDeBytes(10 * 1024 * 1024)).toBe(MAX_BYTES_PADRAO)
  })

  test.each([null, undefined, 0, -5, 1.5])('valor inválido (%s) → 3 MB', (valor) => {
    expect(limiteDeBytes(valor)).toBe(MAX_BYTES_PADRAO)
  })

  test('formato dos tamanhos mostrados', () => {
    expect(formatarBytes(3_984_588)).toBe('3,8 MB')
    expect(formatarBytes(421_888)).toBe('412 KB')
    expect(formatarBytes(10)).toBe('1 KB')
  })
})
