'use client'

import { useRouter } from 'next/navigation'
import { useOptimistic, useState, useTransition } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { alterarMarketingAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { useToast } from './Toast.tsx'
import estilos from './app.module.css'

/** "Novidades da Baly" (F2): interruptor otimista que volta atrás se o serviço recusar; toast com o registro. */
export function Marketing({ ligado }: { readonly ligado: boolean }) {
  const router = useRouter()
  const { mostrar } = useToast()
  const [valor, setValor] = useState(ligado)
  const [otimista, definirOtimista] = useOptimistic(valor)
  const [erro, setErro] = useState<string | null>(null)
  const [, iniciar] = useTransition()

  return (
    <>
      <label className={estilos.interruptor}>
        <input
          type="checkbox"
          role="switch"
          aria-checked={otimista}
          aria-label={r.novidades}
          checked={otimista}
          onChange={(evento) => {
            const novo = evento.currentTarget.checked
            setErro(null)
            iniciar(async () => {
              definirOtimista(novo)
              const resposta = await alterarMarketingAcao(novo)
              if (resposta.ok) {
                setValor(resposta.dados.marketing)
                mostrar(resposta.dados.marketing ? r.ok_marketing_on : r.ok_marketing_off)
                return
              }
              if (ehErroDeSessao(resposta.erro)) router.replace('/entrar')
              else setErro(resposta.mensagem)
            })
          }}
        />
        <span />
      </label>
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
    </>
  )
}
