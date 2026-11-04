import type { Metadata } from 'next'
import { tituloDaPagina } from '@/components/site/conteudo'
import { FichaDeAcesso } from '@/components/site/FichaDeAcesso'
import { FormVerificar } from '@/components/site/FormVerificar'

/** Verificação do e-mail (V1, V2). Estática: o token do cadastro só é lido pela ação, no servidor. */
export const metadata: Metadata = { title: tituloDaPagina('Confirme seu e-mail'), robots: { index: false } }

export default function Verificar() {
  return (
    <FichaDeAcesso
      rotulo="Quase lá"
      titulo="Confirme seu e-mail"
      chamada="Falta só o código do e-mail"
      passos={['Crie sua conta', 'Confirme o e-mail', 'Cadastre suas notas fiscais', 'Receba os brindes por faixa']}
    >
      <FormVerificar />
    </FichaDeAcesso>
  )
}
