import 'server-only'
import { cookies, headers } from 'next/headers'
import { criarIpConfiavel } from '@baly/core/adaptador'
import type { Contexto } from '@baly/core/nucleo'
import { aparelhoValido, nomesDosCookies } from './cookies.ts'

/**
 * Contexto de cada chamada (arquitetura do apps/web §3): IP, user-agent e aparelho, criados só aqui (o adaptador).
 *
 * - IP: `x-real-ip` **só na Vercel**, onde a plataforma o sobrescreve com o IP de quem conectou. Fora dela o cabeçalho
 *   é forjável, e o IP é o fixo `127.0.0.1`. `X-Forwarded-For` nunca é lido. Na Vercel, sem `x-real-ip` válido, falha
 *   fechado (`criarIpConfiavel` lança e a chamada responde `erro_interno`).
 * - user-agent: cortado em 200 caracteres (o serviço guarda só o HMAC).
 * - aparelho: o UUID do cookie próprio, ou `null`.
 */

export const IP_FORA_DA_VERCEL = '127.0.0.1'
const TAMANHO_DO_USER_AGENT = 200

export interface FonteDoContexto {
  /** Lê um cabeçalho da requisição (nome em minúsculas). */
  readonly cabecalho: (nome: string) => string | null
  /** O valor cru do cookie do aparelho. */
  readonly aparelho: string | undefined
  readonly naVercel: boolean
}

export function montarContexto(fonte: FonteDoContexto): Contexto {
  const ip = criarIpConfiavel(fonte.naVercel ? (fonte.cabecalho('x-real-ip') ?? '') : IP_FORA_DA_VERCEL)
  return {
    ip,
    user_agent: (fonte.cabecalho('user-agent') ?? '').slice(0, TAMANHO_DO_USER_AGENT),
    aparelho: aparelhoValido(fonte.aparelho),
  }
}

/** Páginas estáticas (build e revalidação) não têm requisição: o contexto é o do próprio servidor. */
export function contextoDoServidor(): Contexto {
  return { ip: criarIpConfiavel(IP_FORA_DA_VERCEL), user_agent: 'baly-web-servidor', aparelho: null }
}

export function estaNaVercel(): boolean {
  return process.env.VERCEL === '1'
}

/** A fonte do contexto da requisição atual (Server Component dinâmico, Server Action ou Route Handler). */
export async function fonteDaRequisicao(): Promise<FonteDoContexto> {
  const [h, c] = await Promise.all([headers(), cookies()])
  const naVercel = estaNaVercel()
  return {
    cabecalho: (nome) => h.get(nome),
    aparelho: c.get(nomesDosCookies(naVercel).aparelho)?.value,
    naVercel,
  }
}

/** O nonce da CSP desta requisição (o `proxy.ts` o põe em `x-nonce`), para um `<Script nonce>` em `/app` e `/admin`. */
export async function lerNonce(): Promise<string | undefined> {
  return (await headers()).get('x-nonce') ?? undefined
}
