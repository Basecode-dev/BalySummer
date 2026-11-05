'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'
import type { NomeDoIcone } from './Icone.tsx'

/**
 * Navegação da área do participante, como no `app.html` do colega: no computador, os links do topo (Cartela,
 * Recompensas, Histórico, Perfil); no celular, as abas de baixo, com "Cupom" no centro. A página atual leva
 * `aria-current="page"` (o CSS do colega pinta por ele).
 */

type Rota = '/app' | '/app/brindes' | '/app/cupom' | '/app/historico' | '/app/perfil'

interface Destino {
  readonly href: Rota
  readonly rotulo: string
  readonly icone: NomeDoIcone
}

const TOPO: readonly Destino[] = [
  { href: '/app', rotulo: 'Cartela', icone: 'cartela' },
  { href: '/app/brindes', rotulo: 'Recompensas', icone: 'presente' },
  { href: '/app/historico', rotulo: 'Histórico', icone: 'historico' },
  { href: '/app/perfil', rotulo: 'Perfil', icone: 'perfil' },
]

/** `/app` vale para a cartela e para os termos (como no mockup); o reenvio de foto é do histórico. */
export function destinoAtivo(caminho: string, href: Rota): boolean {
  if (href === '/app') return caminho === '/app' || caminho === '/app/termos'
  if (href === '/app/historico' && caminho.startsWith('/app/cupom/reenviar')) return true
  if (href === '/app/cupom' && caminho.startsWith('/app/cupom/reenviar')) return false
  return caminho === href || caminho.startsWith(`${href}/`)
}

export function NavegacaoTopo() {
  const caminho = usePathname()
  return (
    <nav className={cx('topo__nav')} aria-label="Área do participante">
      {TOPO.map((d) => (
        <Link key={d.href} href={d.href} aria-current={destinoAtivo(caminho, d.href) ? 'page' : undefined}>
          {d.rotulo}
        </Link>
      ))}
    </nav>
  )
}

export function NavegacaoAbas() {
  const caminho = usePathname()
  const [cartela, recompensas, historico, perfil] = TOPO
  const antes = [cartela, recompensas].filter((d) => d !== undefined)
  const depois = [historico, perfil].filter((d) => d !== undefined)
  const aba = (d: Destino) => (
    <Link key={d.href} href={d.href} aria-current={destinoAtivo(caminho, d.href) ? 'page' : undefined}>
      <Icone nome={d.icone} />
      {d.rotulo}
    </Link>
  )
  return (
    <nav className={cx('abas')} aria-label="Área do participante">
      {antes.map(aba)}
      <Link
        href="/app/cupom"
        aria-current={destinoAtivo(caminho, '/app/cupom') ? 'page' : undefined}
        className={cx('abas__cta')}
      >
        <span>
          <Icone nome="mais" />
        </span>
        Cupom
      </Link>
      {depois.map(aba)}
    </nav>
  )
}
