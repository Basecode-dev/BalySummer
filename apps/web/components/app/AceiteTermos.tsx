'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { SubmitEvent } from 'react'
import { aceitarTermosAcao } from '@/lib/acoes/perfil'
import { sairAcao } from '@/lib/acoes/sessao'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'
import { useToast } from './Toast.tsx'

/**
 * O aceite do `app-termos.html` do colega (F5): a caixa "Li e aceito" libera "Aceitar e continuar" →
 * `conta.aceitarTermos` → volta à cartela com o toast dele. "Agora não, sair" encerra a sessão (a Server Action apaga
 * os cookies e vai para `/`). O formulário não ocupa lugar (`display: contents`), como os blocos do mockup.
 */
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
        mostrar('Aceite registrado. Obrigado!')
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
    <form onSubmit={enviar} noValidate style={{ display: 'contents' }}>
      <label className={cx('marcar')}>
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
          Li e aceito a nova versão do <a href="/regulamento">regulamento</a> e do{' '}
          <a href="/regulamento#privacidade">aviso de privacidade</a>.
        </span>
      </label>
      {erro === null ? null : (
        <div className={cx('aviso aviso--erro')} role="status" id="aceite-erro">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      )}
      <div className={cx('acoes')}>
        <button
          className={cx('botao botao--contorno')}
          type="button"
          onClick={() => {
            iniciar(async () => {
              await sairAcao()
            })
          }}
        >
          Agora não, sair
        </button>
        <button className={cx('botao')} id="aceitar" type="submit" disabled={!marcado || pendente}>
          Aceitar e continuar
        </button>
      </div>
    </form>
  )
}
