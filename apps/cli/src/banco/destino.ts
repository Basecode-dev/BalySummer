/**
 * Para onde a CLI aponta: o projeto ligado (pooler com TLS conferido, credenciais do dev) ou a pilha local da
 * Supabase CLI (`supabase start`, no CI). O modo local existe só em loopback: nenhuma combinação de variáveis faz a
 * CLI tratar um host remoto como "local" e pular o TLS.
 */
import { modoDoAmbiente, REF_DESENVOLVIMENTO } from '@baly/core/config'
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

export type DestinoDoBanco = { readonly modo: 'local'; readonly url: string } | { readonly modo: 'ligado' }

/**
 * Banco que a CLI usa (`banco testar`, ataques, matriz). Local com `BALY_MODO=local` (URL padrão da pilha, ou
 * `BALY_DB_URL`) e também quando só `BALY_DB_URL` vem preenchida, como no job `banco` do CI. Fora disso, o projeto
 * ligado. O modo é lido por `modoDoAmbiente()` do core (P-014): qualquer outro valor de `BALY_MODO` é recusado, sem
 * modo "quase local".
 */
export function destinoDoBanco(env: FonteDeEnv): DestinoDoBanco {
  const local = modoDoAmbiente(env) === 'local'
  const indicada = env.BALY_DB_URL?.trim() ?? ''
  if (!local && indicada === '') return { modo: 'ligado' }
  const url = indicada === '' ? URL_LOCAL_PADRAO : indicada
  exigirLoopback(url, indicada === '' ? 'A URL local padrão' : 'BALY_DB_URL', ['postgresql:', 'postgres:'])
  return { modo: 'local', url }
}

/**
 * O projeto ligado só pode ser o de desenvolvimento (D37; v2.0 BD-22): o usuário do pooler é `postgres.<ref>` e o host
 * é o pooler da Supabase. Com outro projeto em `supabase/.temp` (um `supabase link` errado), `seed`, `banco testar`,
 * ataques e roteiros recusam antes de conectar. A mensagem nunca traz a URL.
 */
export function exigirPoolerDoDesenvolvimento(url: string): URL {
  let destino: URL
  try {
    destino = new URL(url.trim())
  } catch {
    throw new ErroDeUso('supabase/.temp/pooler-url não é uma URL válida: rode `pnpm cli diagnostico`.')
  }
  const doDesenvolvimento =
    ['postgresql:', 'postgres:'].includes(destino.protocol) &&
    decodeURIComponent(destino.username) === `postgres.${REF_DESENVOLVIMENTO}` &&
    destino.hostname.endsWith('.pooler.supabase.com')
  if (!doDesenvolvimento) {
    throw new ErroDeUso(
      'O projeto ligado em supabase/.temp não é o de desenvolvimento (BalySummer): a CLI só conecta nele. Confira o `supabase link`.',
    )
  }
  return destino
}
