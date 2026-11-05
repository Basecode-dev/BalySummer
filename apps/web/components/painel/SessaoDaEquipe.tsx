'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Icone } from '@/components/app/Icone'
import { sair } from '@/lib/acoes/equipe'
import { hora, segundosAte } from '@/lib/equipe/datas'
import { mensagem, rotulosDoPainel } from '@/lib/mensagens'
import { px } from './colega.ts'
import { tentar } from './useAcao'
import { useAgora } from './useAgora'

/**
 * Fim da sessão da equipe (8 h, conferidas no banco; Q6), num `small` sob o papel, no rodapé do menu do colega:
 * "Sessão até HH:MM" e, na última meia hora, quanto falta. Vencida, o próximo serviço responde
 * `sessao_equipe_expirada` e a tela leva ao login.
 */
export function FimDaSessao({ expiraEm }: { readonly expiraEm: string }) {
  const agora = useAgora(30_000)
  const restante = agora === null ? null : segundosAte(expiraEm, agora)
  const vencida = restante === 0
  const minutos = restante === null ? null : Math.ceil(restante / 60)
  return (
    <small>
      {vencida ? (
        <span role="status">
          {mensagem('sessao_equipe_expirada')} <Link href="/admin/entrar">{rotulosDoPainel.ir_para_entrar}</Link>
        </span>
      ) : (
        <>
          {rotulosDoPainel.sessao_ate} {hora(expiraEm)}
          {minutos !== null && minutos <= 30 ? ` (faltam ${String(minutos)} min)` : ''}
        </>
      )}
    </small>
  )
}

/** Q7: o "Sair" do colega (encerra no Auth e apaga os cookies da equipe; a sessão do participante continua). */
export function BotaoSair() {
  const router = useRouter()
  const [saindo, setSaindo] = useState(false)
  return (
    <button
      className={px('botao botao--contorno botao--peq')}
      type="button"
      disabled={saindo}
      onClick={() => {
        setSaindo(true)
        void tentar(() => sair()).then(() => {
          router.replace('/admin/entrar')
        })
      }}
    >
      <Icone nome="sair" />
      Sair
    </button>
  )
}
