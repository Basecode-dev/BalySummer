'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { classes } from '@/components/ui/classes'
import estilos from './painel.module.css'

/**
 * Avisos curtos do painel (toasts; guia do front §6.1): uma região `role="status"` com `aria-live="polite"` no layout
 * do painel, que não desmonta entre as páginas dele. A ação devolve o resultado, o cliente avisa e depois navega: o
 * aviso sobrevive à navegação. Só texto do contrato (mensagens) ou rótulo do front; nunca dado pessoal.
 */
interface Aviso {
  readonly id: number
  readonly texto: string
  readonly erro: boolean
}

type Avisar = (texto: string, opcoes?: { readonly erro?: boolean }) => void

const ContextoDosAvisos = createContext<Avisar>(() => undefined)

const DURACAO_MS = 4500

export function ProvedorDeAvisos({ children }: { readonly children: ReactNode }) {
  const [avisos, setAvisos] = useState<readonly Aviso[]>([])
  const proximo = useRef(1)
  const relogios = useRef(new Set<ReturnType<typeof setTimeout>>())

  const avisar = useCallback<Avisar>((texto, opcoes) => {
    const id = proximo.current++
    setAvisos((atuais) => [...atuais.slice(-2), { id, texto, erro: opcoes?.erro === true }])
    const relogio = setTimeout(() => {
      relogios.current.delete(relogio)
      setAvisos((atuais) => atuais.filter((a) => a.id !== id))
    }, DURACAO_MS)
    relogios.current.add(relogio)
  }, [])

  useEffect(() => {
    const ativos = relogios.current
    return () => {
      for (const r of ativos) clearTimeout(r)
    }
  }, [])

  const valor = useMemo(() => avisar, [avisar])

  return (
    <ContextoDosAvisos value={valor}>
      {children}
      <div className={estilos.avisos} role="status" aria-live="polite">
        {avisos.map((a) => (
          <p key={a.id} className={classes(estilos.aviso, a.erro && estilos.avisoErro)}>
            {a.texto}
          </p>
        ))}
      </div>
    </ContextoDosAvisos>
  )
}

export function useAvisos(): Avisar {
  return useContext(ContextoDosAvisos)
}
