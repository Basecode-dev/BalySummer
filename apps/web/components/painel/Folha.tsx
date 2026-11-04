'use client'

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import estilos from './painel.module.css'

/**
 * Folha (`<dialog>` nativo com `showModal()`: foco preso e `Esc` nativos; guia do front §6.1). Abaixo de 560 px vira
 * folha inferior. Ao fechar, o foco volta ao elemento que a abriu.
 */
export interface PropsFolha {
  readonly aberta: boolean
  readonly titulo: string
  readonly aoFechar: () => void
  readonly children: ReactNode
}

export function Folha({ aberta, titulo, aoFechar, children }: PropsFolha) {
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
    <dialog ref={dialogo} className={estilos.folha} aria-labelledby={idDoTitulo}>
      <div className={estilos.folhaTopo}>
        <h2 id={idDoTitulo}>{titulo}</h2>
        <button
          type="button"
          className={estilos.botaoMenu}
          aria-label="Fechar"
          onClick={() => {
            dialogo.current?.close()
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {aberta ? <div className={estilos.folhaCorpo}>{children}</div> : null}
    </dialog>
  )
}
