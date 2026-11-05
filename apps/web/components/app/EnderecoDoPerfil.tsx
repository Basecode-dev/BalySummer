'use client'

import { useState } from 'react'
import { cx } from './colega.ts'
import { JanelaEndereco } from './JanelaEndereco.tsx'

/**
 * A linha "Endereço" dos dados do perfil: o resumo **mascarado** que o servidor manda e o botão "Alterar", que abre a
 * mesma janela de endereço da "Confirmar entrega" (com a senha e o Turnstile).
 */
export function EnderecoDoPerfil({
  resumo,
  nonce,
}: {
  readonly resumo: string | null
  readonly nonce: string | undefined
}) {
  const [aberta, setAberta] = useState(false)
  return (
    <>
      {resumo ?? 'Nenhum endereço cadastrado'}{' '}
      <button
        className={cx('botao botao--texto peq')}
        type="button"
        onClick={() => {
          setAberta(true)
        }}
      >
        {resumo === null ? 'Cadastrar' : 'Alterar'}
      </button>
      <JanelaEndereco
        aberta={aberta}
        aoFechar={() => {
          setAberta(false)
        }}
        recompensa={null}
        nonce={nonce}
      />
    </>
  )
}
