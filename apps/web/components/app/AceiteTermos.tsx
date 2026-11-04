'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { aceitarTermosAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { useToast } from './Toast.tsx'
import estilos from './app.module.css'

/** F5: caixa "Li e aceito" → `conta.aceitarTermos` → volta ao início com o toast. Erro de campo embaixo da caixa. */
export function AceiteTermos() {
  const router = useRouter()
  const { mostrar } = useToast()
  const [marcado, setMarcado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function enviar(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setErro(null)
    iniciar(async () => {
      const resposta = await aceitarTermosAcao(form)
      if (resposta.ok) {
        mostrar(r.termos_ok)
        router.replace('/app')
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        router.replace('/entrar')
        return
      }
      setErro(resposta.campos?.aceite_termos?.mensagem ?? resposta.mensagem)
    })
  }

  return (
    <form className={estilos.pilha} onSubmit={enviar} noValidate>
      <label className={estilos.marcar}>
        <input
          type="checkbox"
          name="aceite_termos"
          value="sim"
          checked={marcado}
          aria-invalid={erro === null ? undefined : true}
          aria-describedby={erro === null ? undefined : 'aceite-erro'}
          onChange={(evento) => {
            setMarcado(evento.currentTarget.checked)
          }}
        />
        <span>
          {r.termos_aceite} <a href="/regulamento">{r.regulamento}</a>
        </span>
      </label>
      {erro === null ? null : (
        <div id="aceite-erro">
          <Alerta tipo="erro">{erro}</Alerta>
        </div>
      )}
      <div>
        <Botao type="submit" carregando={pendente} disabled={!marcado}>
          {r.termos_aceitar}
        </Botao>
      </div>
    </form>
  )
}
