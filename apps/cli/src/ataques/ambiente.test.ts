import { describe, expect, test } from 'vitest'
import { senhaDeTeste } from './ambiente.ts'

describe('senhaDeTeste', () => {
  test('sempre com letra e dígito (password_requirements = letters_digits), longa e diferente a cada conta', () => {
    const senhas = Array.from({ length: 2000 }, () => senhaDeTeste())
    for (const senha of senhas) {
      expect(senha).toMatch(/[A-Za-z]/)
      expect(senha).toMatch(/[0-9]/)
      expect(senha.length).toBeGreaterThanOrEqual(32)
    }
    expect(new Set(senhas).size).toBe(senhas.length)
  })
})
