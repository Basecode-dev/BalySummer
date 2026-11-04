import type { Metadata } from 'next'
import { tituloDaPagina } from '@/components/site/conteudo'
import { FichaDeAcesso } from '@/components/site/FichaDeAcesso'
import { FormCadastro } from '@/components/site/FormCadastro'

/** Cadastro (C1 a C3). Estática: o formulário é um Client Component; o token do cadastro fica em cookie `HttpOnly`. */
export const metadata: Metadata = { title: tituloDaPagina('Cadastro') }

export default function Cadastro() {
  return (
    <FichaDeAcesso
      rotulo="Ficha de inscrição"
      titulo="Crie sua conta"
      subtitulo="Para maiores de 18 anos, residentes no Brasil. Uma conta por CPF."
      chamada="Compre Baly e junte pontos para os brindes"
      passos={['Crie sua conta', 'Confirme o e-mail', 'Cadastre suas notas fiscais', 'Receba os brindes por faixa']}
    >
      <FormCadastro />
    </FichaDeAcesso>
  )
}
