'use client'

import { usePathname } from 'next/navigation'
import { useLayoutEffect } from 'react'
import { paginas } from './estilos.ts'

/**
 * Animações de entrada do colega (site.js): marca o grupo (`data-grupo`) como visível quando entra na tela. No colega,
 * um script inline punha `.js` no `<html>` antes da pintura; aqui não há script inline, então:
 * - os grupos que já estão na tela quando o JavaScript chega ficam visíveis na hora (já estavam pintados: nada pisca);
 * - só então entra `baly-anima` no `<html>` e os grupos abaixo da dobra se escondem, para entrar ao rolar.
 * Sem JavaScript (ou se ele falhar), nada se esconde. Roda de novo a cada troca de página.
 */
const CLASSE_DO_HTML = 'baly-anima'

export function Revelar() {
  const caminho = usePathname()

  useLayoutEffect(() => {
    const visivel = paginas.visivel
    if (visivel === undefined) return undefined
    const grupos = [...document.querySelectorAll<HTMLElement>('[data-grupo]')].filter(
      (g) => !g.classList.contains(visivel),
    )
    if (!('IntersectionObserver' in window)) {
      for (const g of grupos) g.classList.add(visivel)
      return undefined
    }
    // A mesma margem do colega: o grupo conta como visível quando passa de 88% da altura da janela.
    const limite = window.innerHeight * 0.88
    const pendentes = grupos.filter((g) => {
      const caixa = g.getBoundingClientRect()
      const naTela = caixa.top < limite && caixa.bottom > 0
      if (naTela) g.classList.add(visivel)
      return !naTela
    })
    document.documentElement.classList.add(CLASSE_DO_HTML)
    const observador = new IntersectionObserver(
      (itens) => {
        for (const item of itens) {
          if (item.isIntersecting) {
            item.target.classList.add(visivel)
            observador.unobserve(item.target)
          }
        }
      },
      { threshold: 0, rootMargin: '0px 0px -12% 0px' },
    )
    for (const g of pendentes) observador.observe(g)
    return () => {
      observador.disconnect()
    }
  }, [caminho])

  return null
}
