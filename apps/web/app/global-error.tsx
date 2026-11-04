'use client'

import { Botao } from '@/components/ui/Botao'
import estilos from '@/components/ui/ui.module.css'
import { mensagem, rotulosDaBase } from '@/lib/mensagens'
import './tokens.css'

/**
 * Erro na raiz (substitui o layout): documento próprio, só o texto do contrato. Nunca `error.message`, pilha ou
 * `digest` na tela (podem trazer dado interno); o `digest` fica nos registros do servidor.
 */
export default function ErroGlobal({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <title>Baly Energia Boa Sempre Volta</title>
        <main id="conteudo" className={estilos.paginaSimples}>
          <h1>{mensagem('erro_interno')}</h1>
          <p>
            <Botao
              onClick={() => {
                retry()
              }}
            >
              {rotulosDaBase.tentar_de_novo}
            </Botao>
          </p>
        </main>
      </body>
    </html>
  )
}
