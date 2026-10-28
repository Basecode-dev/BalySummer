import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Env } from '../config/env.ts'
import type { ErroDoBanco } from '../nucleo/mapaSql.ts'
import { exigirServidor, opcoesGlobais, SEM_SESSAO } from './clientes.ts'
import type { OpcoesDeCliente } from './clientes.ts'

export interface RespostaSql {
  readonly data: unknown
  /**
   * Só `code`, `message` e o status HTTP: `details` e `hint` podem trazer dados da linha e não saem daqui. Status 0 =
   * sem resposta (rede), que o núcleo trata como instabilidade, não como defeito (P-154).
   */
  readonly error: ErroDoBanco | null
}

/** O que os serviços podem fazer com a chave secreta: chamar funções `service_role` e usar o Storage. */
export interface DbAdmin {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
  readonly storage: SupabaseClient['storage']
}

/**
 * Cliente com a **chave secreta** (ignora a RLS). Módulo *server-only*: o lint proíbe importar `@baly/core/db` fora
 * de `packages/core` e `apps/cli`. As funções chamadas daqui conferem `p_user_id` + `p_session_id` no banco (D34).
 */
export function criarDbAdmin(
  env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>,
  opcoes: OpcoesDeCliente = {},
): DbAdmin {
  exigirServidor()
  const cliente = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: SEM_SESSAO,
    global: opcoesGlobais(opcoes),
  })
  return {
    async rpc(funcao, args) {
      const resposta = await cliente.rpc(funcao, args)
      const data: unknown = resposta.data
      const { error, status } = resposta
      return {
        data: data ?? null,
        error: error === null ? null : { code: error.code, message: error.message, status },
      }
    },
    storage: cliente.storage,
  }
}
