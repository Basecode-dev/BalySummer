'use client'

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { px } from './colega.ts'

/**
 * A janela do colega (`.janela`, `<dialog>` com `showModal()`: foco preso e `Esc` nativos; abaixo de 560 px vira
 * folha inferior; `lateral` = `.janela--lateral`, a ficha do participante). Clique no fundo fecha. Ao fechar, o foco
 * volta ao elemento que a abriu.
 */
export interface PropsFolha {
  readonly aberta: boolean
  readonly titulo: string
  readonly aoFechar: () => void
  readonly lateral?: boolean
  readonly children: ReactNode
}

export function Folha({ aberta, titulo, aoFechar, lateral = false, children }: PropsFolha) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const origem = useRef<Element | null>(null)
  const idDoTitulo = useId()

  useEffect(() => {
    const el = dialogo.current
    if (el === null) return
    if (aberta && !el.open) {
      origem.current = document.activeElement
      el.showModal()
    } else if (!aberta && el.open) {
      el.close()
    }
  }, [aberta])

  useEffect(() => {
    const el = dialogo.current
    if (el === null) return
    const fechou = () => {
      const voltar = origem.current
      if (voltar instanceof HTMLElement) voltar.focus()
      aoFechar()
    }
    el.addEventListener('close', fechou)
    return () => {
      el.removeEventListener('close', fechou)
    }
  }, [aoFechar])

  return (
    <dialog
      ref={dialogo}
      className={px('janela', lateral && 'janela--lateral')}
      aria-labelledby={idDoTitulo}
      onClick={(evento) => {
        if (evento.target === dialogo.current) dialogo.current.close()
      }}
    >
      <div className={px('janela__topo')}>
        <h2 id={idDoTitulo}>{titulo}</h2>
        <button
          className={px('fechar')}
          type="button"
          aria-label="Fechar"
          onClick={() => {
            dialogo.current?.close()
          }}
        >
          ×
        </button>
      </div>
      {aberta ? <div className={px('janela__corpo')}>{children}</div> : null}
    </dialog>
  )
}
