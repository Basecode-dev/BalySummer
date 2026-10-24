/**
 * Para onde a CLI aponta: o projeto ligado (pooler com TLS conferido, credenciais do dev) ou a pilha local da
 * Supabase CLI (`supabase start`, no CI). O modo local existe só em loopback: nenhuma combinação de variáveis faz a
 * CLI tratar um host remoto como "local" e pular o TLS.
 */
import type { FonteDeEnv } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'

/** Postgres da pilha local da Supabase CLI. A senha é a padrão da pilha descartável, não uma credencial. */
export const URL_LOCAL_PADRAO = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** Verdadeiro só para o próprio computador. `new URL()` devolve o IPv6 entre colchetes. */
export function ehLoopback(hostname: string): boolean {
  return LOOPBACK.has(hostname.toLowerCase())
}

/** Confere que a URL é bem formada, do protocolo esperado e aponta para loopback. A mensagem nunca traz a URL. */
export function exigirLoopback(url: string, variavel: string, protocolos: readonly string[]): URL {
  let destino: URL
  try {
    destino = new URL(url)
  } catch {
    throw new ErroDeUso(`${variavel} não é uma URL válida.`)
  }
  if (!protocolos.includes(destino.protocol)) {
    throw new ErroDeUso(`${variavel} precisa usar ${protocolos.join(' ou ')}.`)
  }
  if (!ehLoopback(destino.hostname)) {
    throw new ErroDeUso(`${variavel} só pode apontar para este computador (127.0.0.1, localhost ou ::1).`)
  }
  return destino
}

/** `BALY_MODO=local` liga o modo local; qualquer outro valor preenchido é recusado, para não haver modo "quase". */
export function modoLocal(env: FonteDeEnv): boolean {
  const modo = env.BALY_MODO?.trim() ?? ''
  if (modo !== '' && modo !== 'local') throw new ErroDeUso('BALY_MODO só aceita o valor "local".')
  return modo === 'local'
}

export type DestinoDoBanco = { readonly modo: 'local'; readonly url: string } | { readonly modo: 'ligado' }

/**
 * Banco que a CLI usa (`banco testar`, ataques, matriz). Local com `BALY_MODO=local` (URL padrão da pilha, ou
 * `BALY_DB_URL`) e também quando só `BALY_DB_URL` vem preenchida, como no job `banco` do CI. Fora disso, o projeto
 * ligado.
 */
export function destinoDoBanco(env: FonteDeEnv): DestinoDoBanco {
  const local = modoLocal(env)
  const indicada = env.BALY_DB_URL?.trim() ?? ''
  if (!local && indicada === '') return { modo: 'ligado' }
  const url = indicada === '' ? URL_LOCAL_PADRAO : indicada
  exigirLoopback(url, indicada === '' ? 'A URL local padrão' : 'BALY_DB_URL', ['postgresql:', 'postgres:'])
  return { modo: 'local', url }
}
