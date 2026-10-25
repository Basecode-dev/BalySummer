import { createClient } from '@supabase/supabase-js'
import type { Env } from '../config/env.ts'
import { opcoesGlobais } from './clientes.ts'
import type { OpcoesDeCliente } from './clientes.ts'

export type DbUsuario = ReturnType<typeof criarDbUsuario>

/**
 * Cliente de **leitura com RLS**: chave publicável + o access token do próprio usuário. Com `accessToken`, o
 * supabase-js desliga o `auth` do cliente: nada de sessão guardada nem renovada aqui. Escrita nunca passa por ele
 * (D34): vai pelo serviço, com a chave secreta, numa função que confere a sessão no banco.
 */
export function criarDbUsuario(
  env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>,
  token: string,
  opcoes: OpcoesDeCliente = {},
) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    accessToken: () => Promise.resolve(token),
    global: opcoesGlobais(opcoes),
  })
}
