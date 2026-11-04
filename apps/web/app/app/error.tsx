'use client'

import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { mensagem, rotulosDaBase } from '@/lib/mensagens'

/**
 * Erro inesperado numa página de `/app`: só o texto do contrato (nunca `error.message`, pilha ou `digest`, que podem
 * trazer dado interno). A moldura continua; "Tentar de novo" busca a página outra vez.
 */
export default function ErroDaArea({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return (
    <>
      <Alerta tipo="erro">{mensagem('erro_interno')}</Alerta>
      <div>
        <Botao
          onClick={() => {
            retry()
          }}
        >
          {rotulosDaBase.tentar_de_novo}
        </Botao>
      </div>
    </>
  )
}
