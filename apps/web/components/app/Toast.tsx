'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import estilos from './app.module.css'

/**
 * Toasts da área do participante (guia do front §6.1): uma região `role="status"` sempre presente no layout de `/app`
 * (o leitor de tela anuncia a mudança), alimentada pelo cliente. Sobrevive à navegação dentro de `/app`, porque o
 * layout não desmonta. O texto vem sempre dos rótulos ou de `mensagem(codigo)`.
 */

interface ContextoDoToast {
  readonly mostrar: (texto: string) => void
}

const Contexto = createContext<ContextoDoToast>({ mostrar: () => undefined })

const DURACAO_MS = 3500

export function ProvedorDeToast({ children }: { readonly children: ReactNode }) {
  const [texto, setTexto] = useState<string | null>(null)
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null)

  const mostrar = useCallback((novo: string) => {
    if (relogio.current !== null) clearTimeout(relogio.current)
    setTexto(novo)
    relogio.current = setTimeout(() => {
      setTexto(null)
    }, DURACAO_MS)
  }, [])

  useEffect(
    () => () => {
      if (relogio.current !== null) clearTimeout(relogio.current)
    },
    [],
  )

  const valor = useMemo(() => ({ mostrar }), [mostrar])

  return (
    <Contexto value={valor}>
      {children}
      <div role="status" aria-live="polite">
        {texto === null ? null : <p className={estilos.toast}>{texto}</p>}
      </div>
    </Contexto>
  )
}

export function useToast(): ContextoDoToast {
  return useContext(Contexto)
}
