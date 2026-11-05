import { describe, expect, test } from 'vitest'
import {
  CABECALHOS_GLOBAIS,
  cspComNonce,
  cspPublica,
  origemSupabaseDaCsp,
  origemSupabaseDoProcesso,
  origemSupabasePermitida,
} from './cabecalhos.ts'

const PRODUCAO = { desenvolvimento: false, naVercel: true }
const SUPABASE = 'https://abcdefghij0123456789.supabase.co'

function diretiva(csp: string, nome: string): string[] {
  const achada = csp.split('; ').find((d) => d.split(' ')[0] === nome)
  return achada === undefined ? [] : achada.split(' ').slice(1)
}

describe('CSP das páginas públicas (fixa, sem nonce)', () => {
  test('script só do próprio site e do Turnstile; nada de eval em produção; resto estrito', () => {
    const csp = cspPublica(PRODUCAO)
    expect(diretiva(csp, 'script-src')).toEqual(["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com'])
    expect(diretiva(csp, 'frame-ancestors')).toEqual(["'none'"])
    expect(diretiva(csp, 'object-src')).toEqual(["'none'"])
    expect(diretiva(csp, 'base-uri')).toEqual(["'none'"])
    expect(diretiva(csp, 'form-action')).toEqual(["'self'"])
    expect(diretiva(csp, 'connect-src')).toEqual(["'self'"])
    expect(csp).toContain('upgrade-insecure-requests')
  })

  test('brindes_especificacao: a origem do Supabase entra só no img-src (foto dos brindes), nunca no connect-src', () => {
    const csp = cspPublica({ ...PRODUCAO, origemSupabase: SUPABASE })
    expect(diretiva(csp, 'img-src')).toEqual(["'self'", 'data:', 'blob:', SUPABASE])
    expect(diretiva(csp, 'connect-src')).toEqual(["'self'"])
    expect(diretiva(cspPublica({ ...PRODUCAO, origemSupabase: null }), 'img-src')).toEqual(["'self'", 'data:', 'blob:'])
    expect(diretiva(cspPublica(PRODUCAO), 'img-src')).toEqual(["'self'", 'data:', 'blob:'])
  })

  test('origem do Supabase lida do processo (next.config): projeto ligado, pilha local e nada inventado', () => {
    expect(origemSupabaseDoProcesso({ SUPABASE_URL: SUPABASE })).toBe(SUPABASE)
    expect(origemSupabaseDoProcesso({ SUPABASE_URL: SUPABASE, VERCEL: '1' })).toBe(SUPABASE)
    expect(origemSupabaseDoProcesso({ BALY_MODO: 'local' })).toBe('http://127.0.0.1:54321')
    expect(origemSupabaseDoProcesso({ BALY_MODO: 'local', BALY_API_URL: 'http://localhost:54321' })).toBe(
      'http://localhost:54321',
    )
    expect(origemSupabaseDoProcesso({ BALY_MODO: 'local', VERCEL: '1' })).toBeNull()
    expect(origemSupabaseDoProcesso({})).toBeNull()
    expect(origemSupabaseDoProcesso({ SUPABASE_URL: "https://x.supabase.co'; script-src *" })).toBeNull()
  })

  test("no next dev: 'unsafe-eval' (pilhas de erro do React); fora da Vercel, sem upgrade-insecure-requests", () => {
    const csp = cspPublica({ desenvolvimento: true, naVercel: false })
    expect(diretiva(csp, 'script-src')).toContain("'unsafe-eval'")
    expect(csp).not.toContain('upgrade-insecure-requests')
  })
})

describe('CSP com nonce (/app e /admin)', () => {
  const base = { ...PRODUCAO, nonce: 'bm9uY2UtZGUtdGVzdGUtMTIz', origemSupabase: SUPABASE, wasm: false }

  test("nonce + 'strict-dynamic', sem 'unsafe-inline' em script; Supabase só em img e connect", () => {
    const csp = cspComNonce(base)
    const script = diretiva(csp, 'script-src')
    expect(script).toContain(`'nonce-${base.nonce}'`)
    expect(script).toContain("'strict-dynamic'")
    expect(script).not.toContain("'unsafe-inline'")
    expect(script).not.toContain("'unsafe-eval'")
    expect(script).not.toContain("'wasm-unsafe-eval'")
    expect(diretiva(csp, 'img-src')).toContain(SUPABASE)
    expect(diretiva(csp, 'connect-src')).toEqual(["'self'", SUPABASE])
    expect(diretiva(csp, 'frame-src')).toEqual(['https://challenges.cloudflare.com'])
  })

  test("'wasm-unsafe-eval' só quando a rota tem o leitor de QR", () => {
    expect(diretiva(cspComNonce({ ...base, wasm: true }), 'script-src')).toContain("'wasm-unsafe-eval'")
  })

  test('nonce fora do formato é recusado (não fecha a diretiva nem injeta outra)', () => {
    expect(() => cspComNonce({ ...base, nonce: "abc'; script-src *" })).toThrow('nonce_invalido')
    expect(() => cspComNonce({ ...base, nonce: 'curto' })).toThrow('nonce_invalido')
  })

  test('sem origem do Supabase, só o próprio site', () => {
    expect(diretiva(cspComNonce({ ...base, origemSupabase: null }), 'connect-src')).toEqual(["'self'"])
  })
})

describe('origem do Supabase na CSP', () => {
  test.each([
    [SUPABASE, SUPABASE],
    ['http://127.0.0.1:54321', 'http://127.0.0.1:54321'],
    ['https://abcdefghij0123456789.supabase.co/rest', null],
    ["https://x.supabase.co; script-src 'unsafe-inline'", null],
    ['https://evil.example.com', null],
    [undefined, null],
  ])('%s → %s', (url, esperado) => {
    expect(origemSupabaseDaCsp(url)).toBe(esperado)
  })
})

describe('origem do Supabase do projeto (CSP e envio da foto)', () => {
  const LOOPBACK = 'http://127.0.0.1:54321'

  test('HTTPS do projeto vale em qualquer ambiente', () => {
    expect(origemSupabasePermitida({ url: SUPABASE, local: false, naVercel: true })).toBe(SUPABASE)
    expect(origemSupabasePermitida({ url: SUPABASE, local: false, naVercel: false })).toBe(SUPABASE)
  })

  test('loopback só na pilha local, fora da Vercel', () => {
    expect(origemSupabasePermitida({ url: LOOPBACK, local: true, naVercel: false })).toBe(LOOPBACK)
    expect(origemSupabasePermitida({ url: LOOPBACK, local: false, naVercel: false })).toBeNull()
    expect(origemSupabasePermitida({ url: LOOPBACK, local: true, naVercel: true })).toBeNull()
  })

  test.each([undefined, '', 'https://atacante.example', 'http://abcdefghij0123456789.supabase.co'])(
    '%s → null (falha fechado)',
    (url) => {
      expect(origemSupabasePermitida({ url, local: true, naVercel: false })).toBeNull()
    },
  )
})

test('cabeçalhos globais: HSTS, nosniff, DENY, COOP, Referrer-Policy e Permissions-Policy', () => {
  expect(Object.fromEntries(CABECALHOS_GLOBAIS.map((c) => [c.key, c.value]))).toEqual({
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
  })
})
