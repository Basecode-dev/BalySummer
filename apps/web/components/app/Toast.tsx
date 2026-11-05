'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cx } from './colega.ts'

/**
 * O toast do colega (`.toast`, 3,2 s), numa região `role="status"` sempre presente na moldura de `/app` (o leitor de
 * tela anuncia a mudança). Sobrevive à navegação dentro de `/app`, porque o layout não desmonta. O texto vem sempre dos
 * rótulos ou da mensagem do serviço. A chave muda a cada aviso, para a animação recomeçar.
 */

interface ContextoDoToast {
  readonly mostrar: (texto: string) => void
}

const Contexto = createContext<ContextoDoToast>({ mostrar: () => undefined })

const DURACAO_MS = 3300

export function ProvedorDeToast({ children }: { readonly children: ReactNode }) {
  const [aviso, setAviso] = useState<{ readonly texto: string; readonly id: number } | null>(null)
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null)

  const mostrar = useCallback((texto: string) => {
    if (relogio.current !== null) clearTimeout(relogio.current)
    setAviso((anterior) => ({ texto, id: (anterior?.id ?? 0) + 1 }))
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

  const valor = useMemo(() => ({ mostrar }), [mostrar])

  return (
    <Contexto value={valor}>
      {children}
      <div role="status" aria-live="polite">
        {aviso === null ? null : (
          <div key={aviso.id} className={cx('toast')}>
            {aviso.texto}
          </div>
        )}
      </div>
    </Contexto>
  )
}

export function useToast(): ContextoDoToast {
  return useContext(Contexto)
}
