import 'server-only'
import type { SessaoDoAuth } from '@baly/core/conta'
import { COOKIE_MARCADOR } from '../marcador.ts'

/**
 * Cookies do site (arquitetura do apps/web §2). Todos criados pelo servidor, `HttpOnly` (menos o marcador, que não
 * tem dado). Na Vercel, com o prefixo `__Host-` (exige Secure, Path=/ e nenhum Domain); fora dela (http://localhost),
 * sem o prefixo e sem Secure, senão o navegador recusaria. Participante e equipe têm cookies próprios: sair de um não
 * derruba o outro, e `/app` nunca lê a sessão da equipe (nem `/admin` a do participante).
 *
 * Só funções puras aqui: quem grava é `sessao.ts` (Server Actions) e a borda (`borda.ts`, no `proxy.ts`).
 */

export type Area = 'participante' | 'equipe'

export interface CookiesDaArea {
  readonly acesso: string
  readonly renovacao: string
}

export interface NomesDosCookies {
  readonly participante: CookiesDaArea
  readonly equipe: CookiesDaArea
  readonly cadastro: string
  readonly aparelho: string
  readonly marcador: string
}

const DIA_S = 86_400

/** Validade dos cookies, em segundos. As 8 h da equipe também são conferidas no banco (`private.sessao_valida`). */
export const VALIDADE_S = {
  participante: 30 * DIA_S,
  equipe: 8 * 3600,
  aparelho: 180 * DIA_S,
  /** Teto do token do cadastro (o serviço o sela por 24 h). */
  cadastro: DIA_S,
} as const

export function nomesDosCookies(naVercel: boolean): NomesDosCookies {
  const p = naVercel ? '__Host-' : ''
  return {
    participante: { acesso: `${p}baly_s`, renovacao: `${p}baly_r` },
    equipe: { acesso: `${p}baly_eq_s`, renovacao: `${p}baly_eq_r` },
    cadastro: `${p}baly_cad`,
    aparelho: `${p}baly_ap`,
    marcador: naVercel ? COOKIE_MARCADOR.vercel : COOKIE_MARCADOR.local,
  }
}

export interface OpcoesDoCookie {
  readonly httpOnly: boolean
  readonly secure: boolean
  readonly sameSite: 'lax' | 'strict'
  readonly path: '/'
  readonly maxAge: number
}

export interface CookieParaGravar {
  readonly nome: string
  readonly valor: string
  readonly opcoes: OpcoesDoCookie
}

function opcoes(naVercel: boolean, maxAge: number, extra: Partial<OpcoesDoCookie> = {}): OpcoesDoCookie {
  return { httpOnly: true, secure: naVercel, sameSite: 'lax', path: '/', maxAge, ...extra }
}

/** Equipe com SameSite=Strict: nenhum link de fora chega ao painel com a sessão. */
function opcoesDaSessao(area: Area, naVercel: boolean): OpcoesDoCookie {
  return area === 'equipe'
    ? opcoes(naVercel, VALIDADE_S.equipe, { sameSite: 'strict' })
    : opcoes(naVercel, VALIDADE_S.participante)
}

/**
 * Os cookies de uma sessão que o serviço acabou de devolver (entrar, confirmar, TOTP, renovar). O cookie do access
 * token vive tanto quanto o do refresh: quem decide se o token ainda vale é a `getClaims` (e a borda renova antes de
 * vencer). No participante, também o marcador sem dado.
 */
export function cookiesDaSessao(area: Area, sessao: SessaoDoAuth, naVercel: boolean): CookieParaGravar[] {
  const nomes = nomesDosCookies(naVercel)
  const daArea = nomes[area]
  const lista: CookieParaGravar[] = [
    { nome: daArea.acesso, valor: sessao.access_token, opcoes: opcoesDaSessao(area, naVercel) },
    { nome: daArea.renovacao, valor: sessao.refresh_token, opcoes: opcoesDaSessao(area, naVercel) },
  ]
  if (area === 'participante') {
    lista.push({
      nome: nomes.marcador,
      valor: '1',
      opcoes: opcoes(naVercel, VALIDADE_S.participante, { httpOnly: false }),
    })
  }
  return lista
}

/**
 * Apagar = gravar vazio com `Max-Age=0` e as **mesmas** opções: o navegador recusa um `Set-Cookie` de nome
 * `__Host-` sem Secure e Path=/, e o cookie não seria apagado.
 */
export function cookiesParaApagar(area: Area, naVercel: boolean): CookieParaGravar[] {
  return cookiesDaSessao(area, { access_token: '', refresh_token: '', expira_em: 0 }, naVercel).map((c) => ({
    nome: c.nome,
    valor: '',
    opcoes: { ...c.opcoes, maxAge: 0 },
  }))
}

/** Token do cadastro (`conta criar` → `/verificar`): até o `expira_em` que o serviço devolveu (no máximo 24 h). */
export function cookieDoCadastro(
  token: string,
  expiraEm: string,
  agoraMs: number,
  naVercel: boolean,
): CookieParaGravar {
  const fim = Date.parse(expiraEm)
  const restante = Number.isFinite(fim) ? Math.floor((fim - agoraMs) / 1000) : 0
  const maxAge = Math.min(Math.max(restante, 0), VALIDADE_S.cadastro)
  return { nome: nomesDosCookies(naVercel).cadastro, valor: maxAge > 0 ? token : '', opcoes: opcoes(naVercel, maxAge) }
}

export function cookieDoCadastroApagado(naVercel: boolean): CookieParaGravar {
  return { nome: nomesDosCookies(naVercel).cadastro, valor: '', opcoes: opcoes(naVercel, 0) }
}

/** Identificador do aparelho (sinal antifraude): criado pelo servidor, `HttpOnly`, 180 dias (o Safari corta a 7 dias os criados por JS). */
export function cookieDoAparelho(id: string, naVercel: boolean): CookieParaGravar {
  return { nome: nomesDosCookies(naVercel).aparelho, valor: id, opcoes: opcoes(naVercel, VALIDADE_S.aparelho) }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Só um UUID vale como aparelho; qualquer outro valor (forjado, enorme) é tratado como ausente. */
export function aparelhoValido(valor: string | undefined): string | null {
  return valor !== undefined && UUID.test(valor) ? valor : null
}
