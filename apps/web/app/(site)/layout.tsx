import type { ReactNode } from 'react'
import { preload } from 'react-dom'
import { Cabecalho } from '@/components/site/Cabecalho'
import { Fileira } from '@/components/site/Fileira'
import { Revelar } from '@/components/site/Revelar'
import { Rodape } from '@/components/site/Rodape'

/**
 * Moldura das páginas públicas (estáticas, ○), como no front do colega: cabeçalho laranja, a fileira antes do rodapé
 * e o rodapé amarelo. O menu da sessão é lido no cliente, pelo marcador. Nada de cookie, cabeçalho de requisição ou
 * dado por visita aqui. As fontes do título e da interface são pré-carregadas como na `index.html` dele.
 */
export const revalidate = 60

export default function LayoutDoSite({ children }: { readonly children: ReactNode }) {
  preload('/fonts/fira-sans-extra-condensed-900.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  preload('/fonts/fira-sans-600.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  return (
    <>
      <Cabecalho />
      {children}
      <Fileira />
      <Rodape />
      <Revelar />
    </>
  )
}
