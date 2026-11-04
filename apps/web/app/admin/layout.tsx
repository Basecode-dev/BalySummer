import type { Metadata } from 'next'
import type { ReactNode } from 'react'

/**
 * Tudo em `/admin` fica fora dos buscadores (a borda também manda `X-Robots-Tag: noindex`). Os dois grupos têm a
 * própria moldura: `(acesso)` (entrar, MFA, convite) e `(painel)` (com a sessão completa da equipe).
 */
export const metadata: Metadata = {
  title: { default: 'Painel', template: '%s · Painel Vai de Baly' },
  robots: { index: false, follow: false },
}

export default function LayoutDoAdmin({ children }: { readonly children: ReactNode }) {
  return children
}
