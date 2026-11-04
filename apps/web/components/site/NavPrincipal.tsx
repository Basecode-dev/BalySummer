'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { rotulosDoSite } from '@/lib/mensagens'
import { classes } from '@/components/ui/classes'
import estilos from './site.module.css'

/** Links do cabeçalho; no celular, atrás do botão de menu (o resto do cabeçalho não precisa de JavaScript). */
const LINKS: readonly { readonly href: `/${string}`; readonly rotulo: string }[] = [
  { href: '/', rotulo: 'Início' },
  { href: '/#como-participar', rotulo: 'Como participar' },
  { href: '/premios', rotulo: 'Brindes' },
  { href: '/#produtos', rotulo: 'Produtos' },
  { href: '/#duvidas', rotulo: 'Dúvidas' },
  { href: '/regulamento', rotulo: 'Regulamento' },
]

export function NavPrincipal() {
  const caminho = usePathname()
  const [aberto, setAberto] = useState(false)
  return (
    <nav className={classes(estilos.nav, aberto && estilos.navAberta)} aria-label="Principal">
      <button
        type="button"
        className={estilos.botaoMenu}
        aria-expanded={aberto}
        aria-controls="menu-principal"
        onClick={() => {
          setAberto((a) => !a)
        }}
      >
        <span className="sr-only">{aberto ? rotulosDoSite.fechar_menu : rotulosDoSite.abrir_menu}</span>
        <span aria-hidden="true" className={estilos.barrasDoMenu} />
      </button>
      <ul id="menu-principal" className={estilos.navLista}>
        {LINKS.map(({ href, rotulo }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={href === caminho ? 'page' : undefined}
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
  )
}
