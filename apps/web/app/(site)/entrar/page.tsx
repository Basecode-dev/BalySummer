import type { Metadata } from 'next'
import { tituloDaPagina } from '@/components/site/conteudo'
import { FichaDeAcesso } from '@/components/site/FichaDeAcesso'
import { FormEntrar } from '@/components/site/FormEntrar'

/** Entrar (E1). Estática; a sessão vai para cookies `HttpOnly` pela ação. */
export const metadata: Metadata = { title: tituloDaPagina('Entrar') }

export default function Entrar() {
  return (
    <FichaDeAcesso
      rotulo="Sua conta"
      titulo="Entrar"
      chamada="Que bom ver você de volta"
      passos={['Cadastre suas notas fiscais', 'Acompanhe seus pontos', 'Receba os brindes por faixa']}
    >
      <FormEntrar />
    </FichaDeAcesso>
  )
}
