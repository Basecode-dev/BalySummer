'use client'

import Script from 'next/script'
import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'
import type { AcaoTurnstile } from '@baly/core/nucleo'
import estilos from '../ui/ui.module.css'

/**
 * Widget do Turnstile (guia do front §A.4), carregado com `next/script` **só** na página que o usa (as ações do
 * contrato, `ACOES_TURNSTILE` do núcleo: cadastro, reenviar_codigo, entrar, recuperar, admin_entrar, cupom_url,
 * endereco, lgpd_baixar e perfil; a `resgate` saiu com o "Confirmar entrega" na S-12). O nome da ação vai dentro do
 * token e o serviço confere (um token de "entrar" não serve no "endereco"). O token é de uso único: reinicie depois
 * de cada envio, com sucesso ou não.
 *
 * Em formulário, o widget cria o campo oculto `cf-turnstile-response` (a ação o repassa como `turnstile`). Fora de
 * formulário (passo da foto), use `aoMudar`. Em `/app` e `/admin` (CSP com nonce), passe o `nonce` de `lerNonce()`.
 * No desenvolvimento, a site key é a de teste da Cloudflare (`scripts/dev.ts`).
 */

interface OpcoesTurnstile {
  sitekey: string
  action: AcaoTurnstile
  language: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
}

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opcoes: OpcoesTurnstile): string
      reset(id: string): void
      remove(id: string): void
    }
  }
}

export interface TurnstileControle {
  reiniciar(): void
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export interface PropsTurnstile {
  readonly acao: AcaoTurnstile
  readonly aoMudar?: (token: string | null) => void
  readonly nonce?: string
  readonly ref?: Ref<TurnstileControle>
}

export function Turnstile({ acao, aoMudar, nonce, ref }: PropsTurnstile) {
  const caixa = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const avisar = useRef(aoMudar)
  const [scriptPronto, setScriptPronto] = useState(false)

  useEffect(() => {
    avisar.current = aoMudar
  })

  useEffect(() => {
    const api = window.turnstile
    const el = caixa.current
    if (scriptPronto && api !== undefined && el !== null && widget.current === null) {
      widget.current = api.render(el, {
        sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '',
        action: acao,
        language: 'pt-br',
        callback: (token) => {
          avisar.current?.(token)
        },
        'expired-callback': () => {
          avisar.current?.(null)
        },
        'error-callback': () => {
          avisar.current?.(null)
        },
      })
    }
    return () => {
      if (widget.current !== null) window.turnstile?.remove(widget.current)
      widget.current = null
    }
  }, [scriptPronto, acao])

  useImperativeHandle(ref, () => ({
    reiniciar() {
      if (widget.current !== null) window.turnstile?.reset(widget.current)
      avisar.current?.(null)
    },
  }))

  return (
    <>
      <Script
        src={SCRIPT}
        strategy="afterInteractive"
        {...(nonce === undefined ? {} : { nonce })}
        onReady={() => {
          setScriptPronto(true)
        }}
      />
      <div ref={caixa} className={estilos.turnstile} />
    </>
  )
}
