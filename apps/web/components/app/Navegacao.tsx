'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { classes } from '@/components/ui/classes'
import { Icone } from './Icone.tsx'
import type { NomeDoIcone } from './Icone.tsx'
import estilos from './app.module.css'

/**
 * Navegação da área do participante: no computador, as abas no topo; no celular, a barra inferior com "Enviar nota"
 * no centro (alvos de 44 px, `safe-area-inset`). A página atual leva `aria-current="page"`.
 */

interface Destino {
  readonly href: '/app' | '/app/cupom' | '/app/historico' | '/app/brindes' | '/app/perfil'
  readonly rotulo: string
  readonly icone: NomeDoIcone
}

const DESTINOS: readonly Destino[] = [
  { href: '/app', rotulo: r.nav_inicio, icone: 'inicio' },
  { href: '/app/historico', rotulo: r.nav_notas, icone: 'historico' },
  { href: '/app/cupom', rotulo: r.nav_cupom, icone: 'mais' },
  { href: '/app/brindes', rotulo: r.nav_brindes, icone: 'brinde' },
  { href: '/app/perfil', rotulo: r.nav_perfil, icone: 'perfil' },
]

/** `/app` só na própria página; as outras valem também para as sub-rotas (ex.: o reenvio é de "Minhas notas"). */
export function destinoAtivo(caminho: string, href: Destino['href']): boolean {
  if (href === '/app') return caminho === '/app'
  if (href === '/app/historico' && caminho.startsWith('/app/cupom/reenviar')) return true
  if (href === '/app/cupom' && caminho.startsWith('/app/cupom/reenviar')) return false
  return caminho === href || caminho.startsWith(`${href}/`)
}

export function NavegacaoTopo() {
  const caminho = usePathname()
  return (
    <nav className={estilos.navTopo} aria-label={r.navegacao}>
      {DESTINOS.filter((d) => d.href !== '/app/cupom').map((d) => (
        <Link key={d.href} href={d.href} aria-current={destinoAtivo(caminho, d.href) ? 'page' : undefined}>
          {d.rotulo}
        </Link>
      ))}
    </nav>
  )
}

export function NavegacaoAbas() {
  const caminho = usePathname()
  return (
    <nav className={estilos.abas} aria-label={r.navegacao}>
      {DESTINOS.map((d) => {
        const cta = d.href === '/app/cupom'
        return (
          <Link
            key={d.href}
            href={d.href}
            className={classes(estilos.aba, cta && estilos.abaCta)}
            aria-current={destinoAtivo(caminho, d.href) ? 'page' : undefined}
          >
            {cta ? (
              <span>
                <Icone nome={d.icone} />
              </span>
            ) : (
              <Icone nome={d.icone} />
            )}
            {d.rotulo}
          </Link>
        )
      })}
    </nav>
  )
}
