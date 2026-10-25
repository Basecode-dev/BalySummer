import type { SessaoVerificada } from '../nucleo/sessao.ts'

declare const marcaSessaoEquipe: unique symbol

/** Sessão da equipe: no máximo 8 h desde a entrada com senha (o time-box do Auth só existe no Pro). */
export const DURACAO_DA_SESSAO_DA_EQUIPE_MS = 8 * 3600_000

/**
 * A sessão de quem está no painel (S-02): só nasce aqui, de uma `SessaoVerificada` (getClaims) com `aal2`, TOTP no
 * `amr` e `session_id`. `criada_em` é a 1ª autenticação da sessão (a senha do 1º passo, que é quando o Auth cria a
 * linha em `auth.sessions`); `expira_em = criada_em + 8 h`. Serve para mostrar o prazo: quem decide é o banco
 * (`private.sessao_valida` confere `auth.sessions.created_at` a cada função), nunca este objeto.
 */
export interface SessaoEquipe {
  readonly user_id: string
  readonly session_id: string
  /** ms desde a época. */
  readonly criada_em: number
  readonly expira_em: number
  readonly [marcaSessaoEquipe]: 'SessaoEquipe'
}

export function sessaoEquipeDe(sessao: SessaoVerificada): SessaoEquipe | null {
  if (sessao.aal !== 'aal2' || sessao.session_id === '' || sessao.amr.length === 0) return null
  if (!sessao.amr.some((metodo) => metodo.method === 'totp')) return null
  const criadaEm = Math.min(...sessao.amr.map((metodo) => metodo.timestamp)) * 1000
  if (!Number.isFinite(criadaEm)) return null
  const equipe = {
    user_id: sessao.user_id,
    session_id: sessao.session_id,
    criada_em: criadaEm,
    expira_em: criadaEm + DURACAO_DA_SESSAO_DA_EQUIPE_MS,
  }
  return Object.freeze(equipe) as SessaoEquipe
}

/** Vencida pelo relógio local (só para avisar antes; o banco recusa de qualquer jeito). */
export function sessaoEquipeVencida(sessao: SessaoEquipe, agora: number = Date.now()): boolean {
  return agora >= sessao.expira_em
}
