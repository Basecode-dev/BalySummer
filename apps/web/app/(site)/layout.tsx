import type { ReactNode } from 'react'
import { Cabecalho } from '@/components/site/Cabecalho'
import { Rodape } from '@/components/site/Rodape'

/**
 * Moldura das páginas públicas (estáticas, ○): cabeçalho com o menu da sessão (lido no cliente, pelo marcador) e
 * rodapé com a promotora. Nada de cookie, cabeçalho de requisição ou dado por visita aqui.
 */
export const revalidate = 60

export default function LayoutDoSite({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <Cabecalho />
      {children}
      <Rodape />
    </>
  )
}
