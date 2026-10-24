import { createClient } from '@supabase/supabase-js'
import type { Env } from '../config/env.ts'

// Nada de sessão guardada em disco ou renovada sozinha: cada chamada do servidor é explícita.
export const SEM_SESSAO = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const

/** Só para testes: troca o `fetch` por um dublê (nenhuma requisição de verdade). */
export interface OpcoesDeCliente {
  readonly fetch?: typeof fetch
}

export function opcoesGlobais(opcoes: OpcoesDeCliente, headers: Record<string, string> = {}) {
  return opcoes.fetch === undefined ? { headers } : { headers, fetch: opcoes.fetch }
}

/**
 * Cliente com a chave secreta: ignora a RLS. Só para o que nenhuma função SQL cobre (administração do Auth, URLs
 * assinadas do Storage, jobs). Nunca é entregue a um comando de participante.
 */
export function criarClienteAdmin(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: SEM_SESSAO })
}

/** Cliente com a chave publicável, sem sessão: enxerga o que um visitante anônimo enxerga. */
export function criarClientePublico(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: SEM_SESSAO })
}
