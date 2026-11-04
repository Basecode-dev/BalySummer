import { Alerta } from '@/components/ui/Alerta'
import estilos from '@/components/ui/ui.module.css'
import { lerEu } from '@/lib/dados/equipe'

/**
 * Placeholder da frente base (a frente painel substitui pelo dashboard): página **dinâmica** (ƒ), com a sessão do
 * cookie `HttpOnly` da equipe (nunca a do participante). Sem sessão completa (senha + TOTP), vai para `/admin/entrar`.
 */
export default async function Painel() {
  const eu = await lerEu()
  return (
    <main id="conteudo" className={estilos.paginaSimples}>
      {eu.ok ? <h1>Painel · {eu.dados.nome}</h1> : <Alerta tipo="erro">{eu.mensagem}</Alerta>}
    </main>
  )
}
