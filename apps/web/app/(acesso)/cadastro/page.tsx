import type { Metadata } from 'next'
import { ax } from '@/components/site/estilos'
import { FormCadastro } from '@/components/site/FormCadastro'

/**
 * Cadastro (C1 a C3), como a `cadastro.html` do colega. Estática: o formulário é um Client Component; o token do
 * cadastro fica em cookie `HttpOnly`.
 */
export const metadata: Metadata = { title: { absolute: 'Cadastro · Vai e Volta Baly' } }

export default function Cadastro() {
  return (
    <main className={ax('split__form')} id="conteudo">
      <span className={ax('rotulo')}>Ficha de inscrição</span>
      <h1>Crie sua conta</h1>
      <p>Leva menos de 2 minutos. Depois é só cadastrar suas notas.</p>
      <FormCadastro />
    </main>
  )
}
