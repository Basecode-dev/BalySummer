import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Env } from '../config/env.ts'
import { cabecalhosDoAuth } from '../nucleo/ip.ts'
import type { IpConfiavel } from '../nucleo/ip.ts'
import { opcoesGlobais, SEM_SESSAO } from './clientes.ts'
import type { OpcoesDeCliente } from './clientes.ts'

export type AuthSessao = SupabaseClient['auth']

/**
 * Cliente **só do Auth**, com a chave secreta e o `Sb-Forwarded-For` derivado do `IpConfiavel`: os limites por IP do
 * Auth passam a valer por participante, não pelo IP do servidor. Um por requisição, sem sessão guardada. Lembrete
 * (Dia 0): com a chave secreta o Auth pula o próprio CAPTCHA, por isso o serviço valida o Turnstile antes.
 */
export function criarAuthSessao(
  env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>,
  ip: IpConfiavel,
  opcoes: OpcoesDeCliente = {},
): AuthSessao {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: SEM_SESSAO,
    global: opcoesGlobais(opcoes, { ...cabecalhosDoAuth(ip) }),
  }).auth
}

/**
 * Cliente do Auth com a chave publicável, só para `getClaims()`: verifica a assinatura localmente com as chaves
 * públicas do projeto (JWKS, guardadas em memória pelo supabase-js) e não age em nome de ninguém.
 */
export function criarAuthVerificacao(
  env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>,
  opcoes: OpcoesDeCliente = {},
): AuthSessao {
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: SEM_SESSAO,
    global: opcoesGlobais(opcoes),
  }).auth
}
