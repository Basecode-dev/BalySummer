'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { classes } from '@/components/ui/classes'
import { MenuSessao } from './MenuSessao.tsx'
import { cx } from './estilos.ts'

/**
 * Cabeçalho do site, como o do colega (index.html e regulamento.html; comportamento do site.js): menu do celular e
 * barra que some ao descer e volta ao subir. As ações da direita dependem da sessão (`MenuSessao`, pelo marcador).
 */
const LINKS: readonly { readonly href: `/${string}`; readonly rotulo: string }[] = [
  { href: '/', rotulo: 'Início' },
  { href: '/#como-funciona', rotulo: 'Como funciona' },
  { href: '/#premios', rotulo: 'Prêmios' },
  { href: '/#produtos', rotulo: 'Produtos' },
  { href: '/#duvidas', rotulo: 'Dúvidas' },
  { href: '/regulamento', rotulo: 'Regulamento' },
]

export function Cabecalho() {
  const caminho = usePathname()
  const [aberto, setAberto] = useState(false)
  const [oculto, setOculto] = useState(false)
  const abertoAgora = useRef(aberto)

  useEffect(() => {
    abertoAgora.current = aberto
    if (aberto) setOculto(false)
  }, [aberto])

  // Navbar some ao descer e volta ao subir (site.js do colega).
  useEffect(() => {
    let ultimo = window.scrollY
    let pendente = false
    function aoRolar() {
      if (pendente) return
      pendente = true
      requestAnimationFrame(() => {
        const y = window.scrollY
        const delta = y - ultimo
        if (abertoAgora.current || y < 120) setOculto(false)
        else if (delta > 6) setOculto(true)
        else if (delta < -6) setOculto(false)
        if (Math.abs(delta) > 6) ultimo = y
        pendente = false
      })
    }
    window.addEventListener('scroll', aoRolar, { passive: true })
    return () => {
      window.removeEventListener('scroll', aoRolar)
    }
  }, [])

  return (
    <header className={classes(cx('cabecalho naCarga'), aberto && cx('aberto'), oculto && cx('cabecalho--oculto'))}>
      <div className={cx('cabecalho__conteudo')} data-anima="topo">
        <nav className={cx('cabecalho__nav')} aria-label="Principal">
          <button
            className={cx('cabecalho__menu')}
            type="button"
            aria-label={aberto ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={aberto}
            onClick={() => {
              setAberto((a) => !a)
            }}
          >
            <span />
            <span />
            <span />
          </button>
          <ul>
            {LINKS.map(({ href, rotulo }) => (
              <li key={href}>
                <Link
                  href={href}
                  // Como no colega: só a página interna fica marcada (no início, nenhum item).
                  aria-current={href !== '/' && href === caminho ? 'page' : undefined}
                  onClick={() => {
                    setAberto(false)
                  }}
                >
                  {rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={cx('cabecalho__acoes')}>
          <MenuSessao />
        </div>
      </div>
    </header>
  )
}
