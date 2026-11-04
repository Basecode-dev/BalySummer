import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import estilos from '@/components/ui/ui.module.css'
import { publico } from '@/lib/servicos'

/**
 * Placeholder da frente base (a frente site substitui): prova que a página pública é **estática** (○ no build),
 * revalidada a cada 60 s, e lê o catálogo pelo `publico()` sem cookie nem cabeçalho de visita.
 */
export const revalidate = 60

export default async function Inicio() {
  const { chamar, leituras } = publico()
  const catalogo = await chamar(leituras.catalogo, {})
  return (
    <main id="conteudo" className={estilos.paginaSimples}>
      <h1>Vai de Baly</h1>
      {catalogo.ok ? (
        <p>{catalogo.dados.length} produtos participantes.</p>
      ) : (
        <Alerta tipo="atencao">{catalogo.mensagem}</Alerta>
      )}
      <p>
        <LinkBotao href="/app" variante="destaque">
          Minha conta
        </LinkBotao>
      </p>
    </main>
  )
}
