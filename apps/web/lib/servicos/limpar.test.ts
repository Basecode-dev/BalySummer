import { describe, expect, expectTypeOf, test } from 'vitest'
import { limpar } from './limpar.ts'

const JWT = 'eyJhbGciOiJFUzI1NiIsImtpZCI6IngifQ.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJh'

describe('limpar (segunda barreira antes do cliente)', () => {
  test('tira sessão, tokens e o token do cadastro, em qualquer profundidade', () => {
    const r = limpar({
      ok: true,
      dados: {
        primeiro_nome: 'Ana',
        sessao: { access_token: JWT, refresh_token: 'r', expira_em: 1 },
        token_cadastro: 'selado',
        lista: [{ access_token: 'a', refresh_token: 'b', id: 1 }],
        fundo: { mais: { refresh_token: 'c', fica: true } },
      },
    })
    expect(r).toEqual({
      ok: true,
      dados: { primeiro_nome: 'Ana', lista: [{ id: 1 }], fundo: { mais: { fica: true } } },
    })
  })

  test('o tipo também perde as chaves secretas', () => {
    const r = limpar({ primeiro_nome: 'Ana', sessao: { access_token: 'x' } })
    expectTypeOf(r).toEqualTypeOf<{ primeiro_nome: string }>()
  })

  test('JWT solto (ou dentro de um texto) sai; em lista, o item sai', () => {
    expect(limpar({ a: JWT, b: `Bearer ${JWT}`, c: 'normal', d: [JWT, 'fica'] })).toEqual({ c: 'normal', d: ['fica'] })
  })

  test('URL assinada do Storage (JWT do próprio Storage) passa: o navegador precisa dela', () => {
    const url_upload = `https://abcdefghij0123456789.supabase.co/storage/v1/object/upload/sign/uploads/x.jpg?token=${JWT}`
    expect(limpar({ foto_id: 'f1', url_upload })).toEqual({ foto_id: 'f1', url_upload })
  })

  test('qr_svg do TOTP sai, menos quando a ação do MFA pede para manter', () => {
    const dados = { fator_id: 'f', qr_svg: 'data:image/svg+xml;utf8,<svg/>' }
    expect(limpar(dados)).toEqual({ fator_id: 'f' })
    const comQr = limpar(dados, { manter: ['qr_svg'] })
    expect(comQr).toEqual(dados)
    expectTypeOf(comQr).toEqualTypeOf<{ fator_id: string; qr_svg: string }>()
  })

  test('valores simples passam; estrutura funda demais (ou circular) não vai ao cliente', () => {
    expect(limpar('texto')).toBe('texto')
    expect(limpar(3)).toBe(3)
    expect(limpar(null)).toBeNull()
    const circular: Record<string, unknown> = { nome: 'x' }
    circular.eu = circular
    expect(() => JSON.stringify(limpar(circular))).not.toThrow()
  })
})
