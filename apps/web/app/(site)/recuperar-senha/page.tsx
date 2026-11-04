import type { Metadata } from 'next'
import { tituloDaPagina } from '@/components/site/conteudo'
import { FichaDeAcesso } from '@/components/site/FichaDeAcesso'
import { FormRecuperar } from '@/components/site/FormRecuperar'

/** Recuperar a senha (E2 e E3, duas etapas na mesma página). Estática. */
export const metadata: Metadata = { title: tituloDaPagina('Recuperar a senha') }

export default function RecuperarSenha() {
  return (
    <FichaDeAcesso
      rotulo="Sua conta"
      titulo="Recuperar a senha"
      subtitulo="Informe o e-mail da conta. Vamos enviar um código de 10 dígitos para criar uma senha nova."
      chamada="Uma senha nova em dois passos"
      passos={['Receba o código no e-mail', 'Crie a senha nova', 'Entre de novo']}
    >
      <FormRecuperar />
    </FichaDeAcesso>
  )
}
