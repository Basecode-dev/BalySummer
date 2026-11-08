import { describe, expect, test } from 'vitest'
import { limitarDeslocamento } from './visor.ts'

describe('arrastar a foto do cupom no visor (08/11)', () => {
  test('sem zoom, a foto fica no centro', () => {
    expect(limitarDeslocamento({ x: 50, y: 70 }, 1, 300, 400, 0)).toEqual({ x: 0, y: 0 })
  })

  test('com zoom, anda até a borda da foto chegar à borda do visor', () => {
    // 2x num visor de 300 × 400: sobram 150 de cada lado na horizontal e 200 na vertical.
    expect(limitarDeslocamento({ x: 100, y: -120 }, 2, 300, 400, 0)).toEqual({ x: 100, y: -120 })
    expect(limitarDeslocamento({ x: 500, y: -900 }, 2, 300, 400, 0)).toEqual({ x: 150, y: -200 })
    expect(limitarDeslocamento({ x: -500, y: 900 }, 3, 300, 400, 0)).toEqual({ x: -300, y: 400 })
  })

  test('girada de lado (90° ou 270°), largura e altura trocam', () => {
    expect(limitarDeslocamento({ x: 500, y: 500 }, 2, 300, 400, 90)).toEqual({ x: 200, y: 150 })
    expect(limitarDeslocamento({ x: 500, y: 500 }, 2, 300, 400, 180)).toEqual({ x: 150, y: 200 })
  })
})
