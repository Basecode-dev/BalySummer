import { describe, expect, test } from 'vitest'
import { hmacSha256Hex } from './hmac.ts'
import { criarSinais } from './sinais.ts'

const BASE64 = Buffer.alloc(32, 5).toString('base64')

describe('sinais: HMAC com SIGNALS_HMAC_KEY e prefixo por uso (S-01, contadores)', () => {
  test('a chave do contador tem o formato que rate_hit_srv e login_*_srv aceitam', () => {
    const chave = criarSinais(BASE64).chave('login', 'ana@teste.local|2001:db8::/48')
    expect(chave).toMatch(/^login:[0-9a-f]{64}$/)
    expect(chave).not.toContain('ana')
  })

  test('o mesmo valor em usos diferentes dá hashes diferentes (o prefixo entra no HMAC)', () => {
    const sinais = criarSinais(BASE64)
    expect(sinais.hash('ip', '198.51.100.7')).not.toBe(sinais.hash('aparelho', '198.51.100.7'))
    expect(sinais.hash('ip', '198.51.100.7')).toBe(hmacSha256Hex(Buffer.from(BASE64, 'base64'), 'ip:198.51.100.7'))
  })

  test('outra chave dá outro hash: sem a chave, o hash não identifica ninguém', () => {
    const outra = criarSinais(Buffer.alloc(32, 6).toString('base64'))
    expect(criarSinais(BASE64).hash('email', 'ana@teste.local')).not.toBe(outra.hash('email', 'ana@teste.local'))
  })

  test('recusa uso fora do formato e chave que não tenha 32 bytes', () => {
    const sinais = criarSinais(BASE64)
    expect(() => sinais.chave('Login', 'x')).toThrow('uso_invalido')
    expect(() => sinais.chave('login:x', 'x')).toThrow('uso_invalido')
    expect(() => criarSinais(Buffer.alloc(16, 1).toString('base64'))).toThrow()
  })
})
