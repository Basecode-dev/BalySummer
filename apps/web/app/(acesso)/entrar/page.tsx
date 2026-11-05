import type { Metadata } from 'next'
import { ax } from '@/components/site/estilos'
import { FormEntrar } from '@/components/site/FormEntrar'

/** Entrar (E1), como a `entrar.html` do colega. Estática; a sessão vai para cookies `HttpOnly` pela ação. */
export const metadata: Metadata = { title: { absolute: 'Entrar · Vai e Volta Baly' } }

export default function Entrar() {
  return (
    <main className={ax('split__form')} id="conteudo">
      <span className={ax('rotulo')}>Acesso do participante</span>
      <h1>Entrar</h1>
      <p>Acesse sua cartela, cadastre cupons e acompanhe suas recompensas.</p>
      <FormEntrar />
    </main>
  )
}
