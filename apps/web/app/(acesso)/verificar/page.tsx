import type { Metadata } from 'next'
import { ax } from '@/components/site/estilos'
import { FormVerificar } from '@/components/site/FormVerificar'

/**
 * Verificação do e-mail (V1, V2), como a `verificar.html` do colega. Estática: o token do cadastro só é lido pela
 * ação, no servidor; o e-mail mascarado do texto vem da passagem em memória (no `FormVerificar`).
 */
export const metadata: Metadata = {
  title: { absolute: 'Confirmar e-mail · Vai e Volta Baly' },
  robots: { index: false },
}

export default function Verificar() {
  return (
    <main className={ax('split__form')} id="conteudo">
      <span className={ax('rotulo')}>Ficha de inscrição</span>
      <h1>Confirme seu e-mail</h1>
      <FormVerificar />
    </main>
  )
}
