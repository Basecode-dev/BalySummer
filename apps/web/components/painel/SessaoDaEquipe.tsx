'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Botao } from '@/components/ui/Botao'
import { sair } from '@/lib/acoes/equipe'
import { hora, segundosAte } from '@/lib/equipe/datas'
import { mensagem, rotulosDoPainel } from '@/lib/mensagens'
import estilos from './painel.module.css'
import { tentar } from './useAcao'
import { useAgora } from './useAgora'

/**
 * Fim da sessão da equipe (8 h, conferidas no banco; Q6): "Sessão até HH:MM" e, na última meia hora, quanto falta, a
 * cada minuto (o leitor de tela ouve só a mudança de estado). Vencida, o próximo serviço responde
 * `sessao_equipe_expirada` e a tela leva ao login.
 */
export function FimDaSessao({ expiraEm }: { readonly expiraEm: string }) {
  const agora = useAgora(30_000)
  const restante = agora === null ? null : segundosAte(expiraEm, agora)
  const vencida = restante === 0
  const minutos = restante === null ? null : Math.ceil(restante / 60)
  return (
    <p className={estilos.mini}>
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
    </p>
  )
}

/** Q7: sair do painel (encerra no Auth e apaga os cookies da equipe; a sessão do participante continua). */
export function BotaoSair() {
  const router = useRouter()
  const [saindo, setSaindo] = useState(false)
  return (
    <Botao
      variante="contorno"
      pequeno
      carregando={saindo}
      onClick={() => {
        setSaindo(true)
        void tentar(() => sair()).then(() => {
          router.replace('/admin/entrar')
        })
      }}
    >
      {rotulosDoPainel.sair}
    </Botao>
  )
}
