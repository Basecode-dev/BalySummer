import type { Metadata } from 'next'
import { FormMfa } from '@/components/painel/FormMfa'

export const metadata: Metadata = { title: 'Autenticador' }

/** Q3: cadastrar o autenticador com a sessão `aal1` (do Q1 ou do convite). Sem sessão, a tela leva ao Q1. */
export default function CadastrarAutenticador() {
  return <FormMfa />
}
