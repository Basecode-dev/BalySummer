import type { Metadata } from 'next'
import { LinkBotao } from '@/components/ui/Botao'
import estilos from '@/components/ui/ui.module.css'
import { rotulosDaBase } from '@/lib/mensagens'

export const metadata: Metadata = { title: rotulosDaBase.pagina_nao_encontrada, robots: { index: false } }

/** 404 estático: nada da URL pedida aparece na página. */
export default function NaoEncontrada() {
  return (
    <main id="conteudo" className={estilos.paginaSimples}>
      <h1>{rotulosDaBase.pagina_nao_encontrada}</h1>
      <p>
        <LinkBotao href="/">{rotulosDaBase.voltar_ao_inicio}</LinkBotao>
      </p>
    </main>
  )
}
