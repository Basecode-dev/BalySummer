import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Env } from '../config/env.ts'
import { cabecalhosDoAuth } from '../nucleo/ip.ts'
import type { IpConfiavel } from '../nucleo/ip.ts'
import { exigirServidor, opcoesGlobais, SEM_SESSAO } from './clientes.ts'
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
  exigirServidor()
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: SEM_SESSAO,
    global: opcoesGlobais(opcoes, { ...cabecalhosDoAuth(ip) }),
  }).auth
}

/** O MFA do Auth em nome de um usuário (enroll, challenge, verify), como o supabase-js o expõe. */
export type MfaDoUsuario = SupabaseClient['auth']['mfa']

/** Chave do "armazenamento" de um cliente MFA: só existe na memória dele, durante uma chamada. */
const CHAVE_DO_MFA = 'baly-mfa'

/**
 * MFA do Auth **em nome do usuário do token** (S-02: `admin mfa`, 2º passo do `admin entrar`), com a chave secreta e
 * o `Sb-Forwarded-For` do `IpConfiavel` (o limite de 15 TOTP por minuto do Auth passa a valer por IP real, não pelo do
 * servidor). Confirmado no dev em 25/10: com a chave secreta no `apikey` e o token do usuário, o Auth age como o
 * usuário (enroll, challenge, verify).
 *
 * O supabase-js só faz MFA a partir de uma sessão guardada: este cliente nasce com um armazenamento em memória, só
 * dele, já com o access token (sem refresh token e com validade que nunca pede renovação: quem decide se o token
 * ainda vale é o Auth, que recusa o vencido). Um cliente por chamada; nada fica guardado depois.
 */
export function criarMfaDoUsuario(
  env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>,
  ip: IpConfiavel,
  token: string,
  opcoes: OpcoesDeCliente = {},
): MfaDoUsuario {
  exigirServidor()
  const memoria = new Map<string, string>([
    [
      CHAVE_DO_MFA,
      JSON.stringify({
        access_token: token,
        refresh_token: '',
        token_type: 'bearer',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }),
    ],
  ])
  const armazenamento = {
    getItem: (chave: string) => memoria.get(chave) ?? null,
    setItem: (chave: string, valor: string) => {
      memoria.set(chave, valor)
    },
    removeItem: (chave: string) => {
      memoria.delete(chave)
    },
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    // `persistSession: true` só para o supabase-js usar o armazenamento indicado (com `false`, ele o ignora).
    auth: { ...SEM_SESSAO, persistSession: true, storage: armazenamento, storageKey: CHAVE_DO_MFA },
    global: opcoesGlobais(opcoes, { ...cabecalhosDoAuth(ip) }),
  }).auth.mfa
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
