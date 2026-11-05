'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { classes } from '@/components/ui/classes'
import { cx, paginas } from './estilos.ts'

/**
 * Gavetas do FAQ do colega (site.js): abrem e fecham animando a altura, uma aberta por vez. Os `<details>` vêm do
 * servidor (abrem por teclado e sem JavaScript); aqui só entra o comportamento, depois da hidratação.
 */
const ABRIR = { duration: 520, easing: 'cubic-bezier(.2, 1, .3, 1)' } as const
const FECHAR = { duration: 340, easing: 'cubic-bezier(.5, 0, .2, 1)' } as const

export function Gavetas({ children }: { readonly children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null)
  const [comJs, setComJs] = useState(false)

  useEffect(() => {
    const raiz = caixa.current
    const classe = paginas.aberta
    if (raiz === null || classe === undefined) return undefined
    const aberta: string = classe
    setComJs(true)
    const reduz = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const gavetas = [...raiz.querySelectorAll<HTMLDetailsElement>(':scope > details')]
    const animacoes = new Map<HTMLDetailsElement, Animation>()

    function corpo(d: HTMLDetailsElement): HTMLElement | null {
      return d.querySelector<HTMLElement>(':scope > div')
    }

    function abrir(d: HTMLDetailsElement) {
      const c = corpo(d)
      animacoes.get(d)?.cancel()
      d.open = true
      d.classList.add(aberta)
      if (c === null || reduz) return
      const altura = c.scrollHeight
      const anim = c.animate([{ height: '0px' }, { height: `${String(altura)}px` }], ABRIR)
      animacoes.set(d, anim)
      anim.onfinish = () => animacoes.delete(d)
    }

    function fechar(d: HTMLDetailsElement) {
      const c = corpo(d)
      animacoes.get(d)?.cancel()
      d.classList.remove(aberta)
      if (c === null || reduz) {
        d.open = false
        return
      }
      const altura = c.getBoundingClientRect().height
      const anim = c.animate([{ height: `${String(altura)}px` }, { height: '0px' }], FECHAR)
      animacoes.set(d, anim)
      anim.onfinish = () => {
        d.open = false
        animacoes.delete(d)
      }
    }

    const ouvintes = gavetas.map((d) => {
      if (d.open) d.classList.add(aberta)
      const resumo = d.querySelector('summary')
      const aoClicar = (evento: Event) => {
        evento.preventDefault()
        if (d.classList.contains(aberta)) {
          fechar(d)
          return
        }
        for (const outra of gavetas) if (outra !== d && outra.classList.contains(aberta)) fechar(outra)
        abrir(d)
      }
      resumo?.addEventListener('click', aoClicar)
      return () => resumo?.removeEventListener('click', aoClicar)
    })
    return () => {
      for (const tirar of ouvintes) tirar()
      for (const anim of animacoes.values()) anim.cancel()
    }
  }, [])

  return (
    <div ref={caixa} className={classes(cx('faqs'), comJs && cx('faqsComJs'))}>
      {children}
    </div>
  )
}
