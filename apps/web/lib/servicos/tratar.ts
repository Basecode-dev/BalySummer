import 'server-only'
import { redirect } from 'next/navigation'
import type { CodigoErro } from '@baly/core/nucleo'
import type { Resposta } from './chamar.ts'
import type { Area } from './cookies.ts'

/**
 * Erro de sessão num Server Component vira redirecionamento para o login da área; qualquer outro erro (inclusive
 * `sem_permissao`) volta para a tela tratar. Destinos fixos: nada de `?next=` (redirecionamento aberto).
 */
const SESSAO: Readonly<Record<Area, ReadonlySet<CodigoErro>>> = {
  participante: new Set(['nao_autenticado', 'sessao_encerrada']),
  equipe: new Set(['nao_autenticado', 'sessao_encerrada', 'sessao_equipe_expirada', 'mfa_obrigatorio']),
}

export const LOGIN: Readonly<Record<Area, '/entrar' | '/admin/entrar'>> = {
  participante: '/entrar',
  equipe: '/admin/entrar',
}

export function exigirSessao<T, C extends CodigoErro>(r: Resposta<T, C>, area: Area): Resposta<T, C> {
  if (!r.ok && SESSAO[area].has(r.erro)) redirect(LOGIN[area])
  return r
}
