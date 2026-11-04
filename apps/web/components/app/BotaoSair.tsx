'use client'

import { useFormStatus } from 'react-dom'
import { Botao } from '@/components/ui/Botao'
import type { VarianteDoBotao } from '@/components/ui/Botao'
import { sairAcao } from '@/lib/acoes/sessao'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

/** Sair (E4): formulário com a Server Action (funciona até sem JavaScript); a ação apaga os cookies e vai para `/`. */
function Enviar({
  rotulo,
  variante,
  bloco,
}: {
  readonly rotulo: string
  readonly variante: VarianteDoBotao
  readonly bloco: boolean
}) {
  const { pending } = useFormStatus()
  return (
    <Botao type="submit" variante={variante} bloco={bloco} carregando={pending}>
      {pending ? r.saindo : rotulo}
    </Botao>
  )
}

export function BotaoSair({
  rotulo = r.sair,
  variante = 'texto',
  bloco = false,
}: {
  readonly rotulo?: string
  readonly variante?: VarianteDoBotao
  readonly bloco?: boolean
}) {
  return (
    <form action={sairAcao}>
      <Enviar rotulo={rotulo} variante={variante} bloco={bloco} />
    </form>
  )
}
