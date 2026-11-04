'use client'

import { useRouter } from 'next/navigation'
import { useCallback } from 'react'
import { mensagem } from '@/lib/mensagens'

/**
 * Chamada de Server Action pelo cliente do painel (guia do front §4.2 e §6.1): falha de rede ou de servidor lança no
 * cliente e vira `erro_interno`; erro de sessão da equipe (encerrada, 8 h vencidas, TOTP velho) leva ao
 * `/admin/entrar`. Destino fixo: nada de `?next=`.
 */
export interface FalhaDaAcao {
  readonly ok: false
  readonly erro: string
  readonly mensagem: string
  readonly campos?: Readonly<Record<string, { readonly erro: string; readonly mensagem: string }>>
  readonly aguarde_s?: number
}

const SESSAO = new Set(['nao_autenticado', 'sessao_encerrada', 'sessao_equipe_expirada', 'mfa_obrigatorio'])

export function falhaInterna(): FalhaDaAcao {
  return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
}

/** A ação sem o redirecionamento de sessão (telas de acesso, que tratam a sessão elas mesmas). */
export async function tentar<T>(acao: () => Promise<T>): Promise<T | FalhaDaAcao> {
  try {
    return await acao()
  } catch {
    return falhaInterna()
  }
}

export function ehErroDeSessao(erro: string): boolean {
  return SESSAO.has(erro)
}

/** Executa a ação; em erro de sessão, já manda ao login (e devolve a falha para a tela parar). */
export function useAcao() {
  const router = useRouter()
  return useCallback(
    async <T extends { readonly ok: boolean }>(acao: () => Promise<T>): Promise<T | FalhaDaAcao> => {
      let r: T | FalhaDaAcao
      try {
        r = await acao()
      } catch {
        return falhaInterna()
      }
      if (!r.ok && 'erro' in r && typeof r.erro === 'string' && ehErroDeSessao(r.erro)) {
        router.replace('/admin/entrar')
      }
      return r
    },
    [router],
  )
}

/** O texto do erro de um campo (de `campos`), ou `null`. */
export function erroDoCampo(r: { readonly ok: boolean } | null, nome: string): string | null {
  if (r === null || r.ok || !('campos' in r)) return null
  const campos = (r as FalhaDaAcao).campos
  return campos?.[nome]?.mensagem ?? null
}
