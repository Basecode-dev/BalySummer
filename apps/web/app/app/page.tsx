import { Alerta } from '@/components/ui/Alerta'
import estilos from '@/components/ui/ui.module.css'
import { lerResumo } from '@/lib/dados/participante'

/**
 * Placeholder da frente base (a frente participante substitui pela cartela): página **dinâmica** (ƒ), com a sessão do
 * cookie `HttpOnly` do participante. Sem sessão, a borda manda para `/entrar`; sessão recusada pelo serviço também.
 */
export default async function Cartela() {
  const resumo = await lerResumo()
  return (
    <main id="conteudo" className={estilos.paginaSimples}>
      {resumo.ok ? <h1>Olá, {resumo.dados.primeiro_nome}</h1> : <Alerta tipo="erro">{resumo.mensagem}</Alerta>}
    </main>
  )
}
