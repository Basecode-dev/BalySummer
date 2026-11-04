import { describe, expect, test } from 'vitest'
import { contextoDoServidor, montarContexto } from './contexto.ts'

const APARELHO = '0b9c6f2e-4a1d-4c3b-9d2e-1f0a7b6c5d4e'

function fonte(cabecalhos: Record<string, string>, naVercel: boolean, aparelho?: string) {
  return {
    cabecalho: (nome: string) => cabecalhos[nome] ?? null,
    aparelho,
    naVercel,
  }
}

describe('contexto da requisição (IpConfiavel)', () => {
  test('fora da Vercel: IP fixo 127.0.0.1, mesmo com x-real-ip e X-Forwarded-For forjados', () => {
    const ctx = montarContexto(
      fonte({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1', 'user-agent': 'ua' }, false),
    )
    expect(ctx.ip).toBe('127.0.0.1')
  })

  test('na Vercel: o x-real-ip (a plataforma sobrescreve); X-Forwarded-For nunca é lido', () => {
    const ctx = montarContexto(fonte({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1' }, true))
    expect(ctx.ip).toBe('203.0.113.9')
  })

  test('na Vercel: IPv6 normalizado e IPv4 mapeado em IPv6 vira IPv4', () => {
    expect(montarContexto(fonte({ 'x-real-ip': '2001:DB8:0:0::1' }, true)).ip).toBe('2001:db8::1')
    expect(montarContexto(fonte({ 'x-real-ip': '::ffff:203.0.113.9' }, true)).ip).toBe('203.0.113.9')
  })

  test.each([
    ['sem x-real-ip', {}],
    ['x-real-ip vazio', { 'x-real-ip': '' }],
    ['lista de IPs', { 'x-real-ip': '203.0.113.9, 198.51.100.1' }],
    ['com porta', { 'x-real-ip': '203.0.113.9:443' }],
    ['lixo', { 'x-real-ip': '<script>' }],
  ])('na Vercel, %s → falha fechado (lança)', (_caso, cabecalhos) => {
    expect(() => montarContexto(fonte(cabecalhos, true))).toThrow('ip_invalido')
  })

  test('user-agent cortado em 200 caracteres; ausente vira texto vazio', () => {
    expect(montarContexto(fonte({ 'user-agent': 'x'.repeat(500) }, false)).user_agent).toHaveLength(200)
    expect(montarContexto(fonte({}, false)).user_agent).toBe('')
  })

  test('aparelho: só o UUID do cookie; qualquer outro valor vira null', () => {
    expect(montarContexto(fonte({}, false, APARELHO)).aparelho).toBe(APARELHO)
    expect(montarContexto(fonte({}, false, 'forjado')).aparelho).toBeNull()
    expect(montarContexto(fonte({}, false)).aparelho).toBeNull()
  })

  test('contexto do servidor (páginas estáticas): loopback, sem aparelho', () => {
    expect(contextoDoServidor()).toEqual({ ip: '127.0.0.1', user_agent: 'baly-web-servidor', aparelho: null })
  })
})
