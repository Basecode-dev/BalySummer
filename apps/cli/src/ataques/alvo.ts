/**
 * API que os ataques com personas usam: a do `BalySummer` (credenciais do dev) ou a da pilha local do CI
 * (`BALY_MODO=local`). Os ataques criam e apagam contas de teste, então só rodam nesses dois lugares (D37).
 */
import { carregarEnv } from '@baly/core/config'
import type { FonteDeEnv } from '@baly/core/config'
import { exigirLoopback, modoLocal } from '../banco/destino.ts'
import { ErroDeUso } from '../saida.ts'

/** Projetos onde os ataques podem criar contas de teste: só o desenvolvimento, que nunca vira produção (D37). */
export const PROJETOS_DE_DESENVOLVIMENTO: readonly string[] = ['secupwrdwffdslkfnkja']

/** Gateway da pilha local da Supabase CLI (`supabase start`). */
export const API_LOCAL_PADRAO = 'http://127.0.0.1:54321'

export interface AlvoDaApi {
  readonly modo: 'ligado' | 'local'
  /** Ref do projeto ligado; nulo na pilha local. */
  readonly projeto: string | null
  readonly url: string
  readonly chavePublicavel: string
  /** Só para criar e apagar as contas de teste (API de administração do Auth). Nunca vai para uma sonda. */
  readonly chaveSecreta: string
}

export function alvoDaApi(env: FonteDeEnv): AlvoDaApi {
  if (modoLocal(env)) {
    const indicada = env.BALY_API_URL?.trim() ?? ''
    const url = indicada === '' ? API_LOCAL_PADRAO : indicada
    exigirLoopback(url, 'BALY_API_URL', ['http:', 'https:'])
    const chavePublicavel = env.BALY_PUBLISHABLE_KEY?.trim() ?? ''
    const chaveSecreta = env.BALY_SECRET_KEY?.trim() ?? ''
    const faltam = [
      ...(chavePublicavel === '' ? ['BALY_PUBLISHABLE_KEY'] : []),
      ...(chaveSecreta === '' ? ['BALY_SECRET_KEY'] : []),
    ]
    if (faltam.length > 0) {
      throw new ErroDeUso(`No modo local, preencha ${faltam.join(' e ')} com as chaves de \`supabase status -o env\`.`)
    }
    return { modo: 'local', projeto: null, url: url.replace(/\/+$/, ''), chavePublicavel, chaveSecreta }
  }

  const credenciais = carregarEnv(env)
  if (!PROJETOS_DE_DESENVOLVIMENTO.includes(credenciais.SUPABASE_PROJECT_REF)) {
    throw new ErroDeUso('Os ataques com contas de teste só rodam no projeto de desenvolvimento ou na pilha local.')
  }
  return {
    modo: 'ligado',
    projeto: credenciais.SUPABASE_PROJECT_REF,
    url: credenciais.SUPABASE_URL,
    chavePublicavel: credenciais.SUPABASE_PUBLISHABLE_KEY,
    chaveSecreta: credenciais.SUPABASE_SECRET_KEY,
  }
}
