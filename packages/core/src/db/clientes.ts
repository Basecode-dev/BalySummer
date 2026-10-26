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
 * A chave secreta só existe no servidor (plano v3 §6, item 2). O lint barra o import fora do servidor onde a
 * configuração da raiz vale; esta trava vale em qualquer lugar: num navegador (`window` e `document` existem), quem
 * cria um cliente com a chave secreta recebe um erro, mesmo que o módulo tenha entrado no pacote do cliente.
 */
export function exigirServidor(): void {
  if ('window' in globalThis && 'document' in globalThis) throw new Error('chave_secreta_fora_do_servidor')
}

/**
 * Cliente com a chave secreta: ignora a RLS. Só para o que nenhuma função SQL cobre (administração do Auth, URLs
 * assinadas do Storage, jobs). Nunca é entregue a um comando de participante.
 */
export function criarClienteAdmin(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>) {
  exigirServidor()
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: SEM_SESSAO })
}

/** Cliente com a chave publicável, sem sessão: enxerga o que um visitante anônimo enxerga. */
export function criarClientePublico(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: SEM_SESSAO })
}
