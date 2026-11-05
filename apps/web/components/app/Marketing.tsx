'use client'

import { useRouter } from 'next/navigation'
import { useOptimistic, useState, useTransition } from 'react'
import { alterarMarketingAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { cx } from './colega.ts'
import { useToast } from './Toast.tsx'

/**
 * "Novidades da Baly" (F2): o interruptor do colega (`.interruptor`), otimista, que volta atrás se o serviço recusar;
 * o toast com as frases do mockup. A falha aparece no próprio toast.
 */
export function Marketing({ ligado }: { readonly ligado: boolean }) {
  const router = useRouter()
  const { mostrar } = useToast()
  const [valor, setValor] = useState(ligado)
  const [otimista, definirOtimista] = useOptimistic(valor)
  const [, iniciar] = useTransition()

  return (
    <label className={cx('interruptor')}>
      <input
        type="checkbox"
        role="switch"
        aria-label="Receber novidades da Baly"
        checked={otimista}
        onChange={(evento) => {
          const novo = evento.currentTarget.checked
          iniciar(async () => {
            definirOtimista(novo)
            const resposta = await alterarMarketingAcao(novo)
            if (resposta.ok) {
              setValor(resposta.dados.marketing)
              mostrar(
                resposta.dados.marketing ? 'Consentimento registrado.' : 'Pronto, você não receberá mais novidades.',
              )
              return
            }
            if (ehErroDeSessao(resposta.erro)) router.replace('/entrar')
            else mostrar(resposta.mensagem)
          })
        }}
      />
      <span />
    </label>
  )
}
