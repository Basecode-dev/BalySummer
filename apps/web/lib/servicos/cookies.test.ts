import { describe, expect, test } from 'vitest'
import {
  aparelhoValido,
  cookieDoAparelho,
  cookieDoCadastro,
  cookiesDaSessao,
  cookiesParaApagar,
  nomesDosCookies,
  VALIDADE_S,
} from './cookies.ts'

const SESSAO = { access_token: 'acesso.jwt.x', refresh_token: 'renova-123', expira_em: 1_900_000_000 }

describe('nomes dos cookies', () => {
  test('na Vercel, todos com o prefixo __Host- (Secure, Path=/, sem Domain)', () => {
    const n = nomesDosCookies(true)
    expect(n).toEqual({
      participante: { acesso: '__Host-baly_s', renovacao: '__Host-baly_r' },
      equipe: { acesso: '__Host-baly_eq_s', renovacao: '__Host-baly_eq_r' },
      cadastro: '__Host-baly_cad',
      aparelho: '__Host-baly_ap',
      marcador: '__Host-baly_m',
    })
  })

  test('fora da Vercel (http://localhost), sem o prefixo (o navegador recusaria __Host- sem Secure)', () => {
    expect(nomesDosCookies(false)).toEqual({
      participante: { acesso: 'baly_s', renovacao: 'baly_r' },
      equipe: { acesso: 'baly_eq_s', renovacao: 'baly_eq_r' },
      cadastro: 'baly_cad',
      aparelho: 'baly_ap',
      marcador: 'baly_m',
    })
  })
})

describe('cookies da sessão', () => {
  test('participante: HttpOnly, SameSite=Lax, 30 dias, mais o marcador sem dado (único legível por JS)', () => {
    const lista = cookiesDaSessao('participante', SESSAO, true)
    expect(lista).toEqual([
      {
        nome: '__Host-baly_s',
        valor: SESSAO.access_token,
        opcoes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: VALIDADE_S.participante },
      },
      {
        nome: '__Host-baly_r',
        valor: SESSAO.refresh_token,
        opcoes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: VALIDADE_S.participante },
      },
      {
        nome: '__Host-baly_m',
        valor: '1',
        opcoes: { httpOnly: false, secure: true, sameSite: 'lax', path: '/', maxAge: VALIDADE_S.participante },
      },
    ])
    expect(VALIDADE_S.participante).toBe(30 * 86_400)
  })

  test('equipe: SameSite=Strict, 8 h, sem marcador', () => {
    const lista = cookiesDaSessao('equipe', SESSAO, true)
    expect(lista.map((c) => c.nome)).toEqual(['__Host-baly_eq_s', '__Host-baly_eq_r'])
    for (const c of lista) {
      expect(c.opcoes).toEqual({ httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: 8 * 3600 })
    }
  })

  test('fora da Vercel, secure: false', () => {
    for (const c of cookiesDaSessao('participante', SESSAO, false)) expect(c.opcoes.secure).toBe(false)
  })

  test('apagar = vazio, Max-Age=0 e as mesmas opções (senão o navegador não apaga um __Host-)', () => {
    const apagados = cookiesParaApagar('equipe', true)
    expect(apagados).toEqual([
      {
        nome: '__Host-baly_eq_s',
        valor: '',
        opcoes: { httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: 0 },
      },
      {
        nome: '__Host-baly_eq_r',
        valor: '',
        opcoes: { httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: 0 },
      },
    ])
    expect(cookiesParaApagar('participante', false).map((c) => c.nome)).toEqual(['baly_s', 'baly_r', 'baly_m'])
  })
})

describe('cadastro e aparelho', () => {
  const agora = Date.parse('2026-11-04T12:00:00Z')

  test('token do cadastro vive até o expira_em do serviço', () => {
    const c = cookieDoCadastro('selado', '2026-11-04T13:00:00Z', agora, true)
    expect(c).toEqual({
      nome: '__Host-baly_cad',
      valor: 'selado',
      opcoes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 3600 },
    })
  })

  test('expira_em vencido ou inválido: cookie já apagado; muito longe: no máximo 24 h', () => {
    expect(cookieDoCadastro('selado', '2026-11-04T11:00:00Z', agora, false)).toMatchObject({
      valor: '',
      opcoes: { maxAge: 0 },
    })
    expect(cookieDoCadastro('selado', 'lixo', agora, false).opcoes.maxAge).toBe(0)
    expect(cookieDoCadastro('selado', '2026-12-04T12:00:00Z', agora, false).opcoes.maxAge).toBe(86_400)
  })

  test('aparelho: HttpOnly, 180 dias; só um UUID vale', () => {
    const id = '0b9c6f2e-4a1d-4c3b-9d2e-1f0a7b6c5d4e'
    expect(cookieDoAparelho(id, true)).toEqual({
      nome: '__Host-baly_ap',
      valor: id,
      opcoes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 180 * 86_400 },
    })
    expect(aparelhoValido(id)).toBe(id)
    expect(aparelhoValido(undefined)).toBeNull()
    expect(aparelhoValido('qualquer-coisa')).toBeNull()
    expect(aparelhoValido(`${id}x`)).toBeNull()
  })
})
