'use client'

import { useFormStatus } from 'react-dom'
import { sairAcao } from '@/lib/acoes/sessao'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'

/**
 * "Sair da conta" do `app-perfil.html` do colega (E4): um formulário com a Server Action (funciona até sem
 * JavaScript; a ação apaga os cookies e vai para `/`). O formulário não ocupa lugar (`display: contents`): o botão
 * fica na coluna como o link do mockup.
 */
function Enviar() {
  const { pending } = useFormStatus()
  return (
    <button className={cx('botao botao--contorno')} type="submit" disabled={pending}>
      <Icone nome="sair" />
      {pending ? 'Saindo…' : 'Sair da conta'}
    </button>
  )
}

export function BotaoSair() {
  return (
    <form action={sairAcao} style={{ display: 'contents' }}>
      <Enviar />
    </form>
  )
}
