'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { px } from './colega.ts'

/**
 * O toast do painel do colega (`.toast`, um por vez, 3,2 s), numa região `role="status"` com `aria-live="polite"` na
 * moldura do painel, que não desmonta entre as páginas dele: a ação devolve o resultado, o cliente avisa e depois
 * navega, e o aviso sobrevive à navegação. Só texto do contrato (mensagens) ou rótulo do front; nunca dado pessoal.
 */
type Avisar = (texto: string, opcoes?: { readonly erro?: boolean }) => void

const ContextoDosAvisos = createContext<Avisar>(() => undefined)

const DURACAO_MS = 3300

export function ProvedorDeAvisos({ children }: { readonly children: ReactNode }) {
  const [aviso, setAviso] = useState<{ readonly id: number; readonly texto: string } | null>(null)
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null)

  const avisar = useCallback<Avisar>((texto) => {
    if (relogio.current !== null) clearTimeout(relogio.current)
    setAviso((anterior) => ({ id: (anterior?.id ?? 0) + 1, texto }))
    relogio.current = setTimeout(() => {
      setAviso(null)
    }, DURACAO_MS)
  }, [])

  useEffect(
    () => () => {
      if (relogio.current !== null) clearTimeout(relogio.current)
    },
    [],
  )

  const valor = useMemo(() => avisar, [avisar])

  return (
    <ContextoDosAvisos value={valor}>
      {children}
      <div role="status" aria-live="polite">
        {aviso === null ? null : (
          <div key={aviso.id} className={px('toast')}>
            {aviso.texto}
          </div>
        )}
      </div>
    </ContextoDosAvisos>
  )
}

export function useAvisos(): Avisar {
  return useContext(ContextoDosAvisos)
}
