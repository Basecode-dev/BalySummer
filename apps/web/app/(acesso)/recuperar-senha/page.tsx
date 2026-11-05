import type { Metadata } from 'next'
import { ax } from '@/components/site/estilos'
import { FormRecuperar } from '@/components/site/FormRecuperar'

/** Recuperar a senha (E2 e E3, duas etapas na mesma página), como a `recuperar-senha.html` do colega. Estática. */
export const metadata: Metadata = { title: { absolute: 'Recuperar senha · Vai e Volta Baly' } }

export default function RecuperarSenha() {
  return (
    <main className={ax('split__form')} id="conteudo">
      <span className={ax('rotulo')}>Acesso do participante</span>
      <h1>Recuperar senha</h1>
      <p>Em dois passos você cria uma senha nova.</p>
      <FormRecuperar />
    </main>
  )
}
