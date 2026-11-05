'use client'

import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { mensagem, rotulosDaBase } from '@/lib/mensagens'

/**
 * Erro inesperado numa página de `/app`: só o texto do contrato (nunca `error.message`, pilha ou `digest`, que podem
 * trazer dado interno), no aviso de erro do colega. A moldura continua; "Tentar de novo" busca a página outra vez.
 */
export default function ErroDaArea({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return (
    <>
      <div className={cx('aviso aviso--erro')} role="status">
        <Icone nome="alerta" />
        <div>{mensagem('erro_interno')}</div>
      </div>
      <div>
        <button
          className={cx('botao')}
          type="button"
          onClick={() => {
            retry()
          }}
        >
          {rotulosDaBase.tentar_de_novo}
        </button>
      </div>
    </>
  )
}
