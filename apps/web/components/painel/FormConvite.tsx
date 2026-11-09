'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { ativar } from '@/lib/acoes/equipe'
import { rotulosDoSite } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { erroDoCampo, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/convite` (Q4), portada 1:1 do `admin-convite.html` do colega: e-mail, código de 10 números do e-mail do
 * convite e senha própria (com o medidor dele), **sem Turnstile** (o convite tem código). Nada vai na URL. Depois,
 * `/admin/mfa` para cadastrar o autenticador. Quem decide se a senha serve é o servidor.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** O medidor do colega (`admin.js`): 8+, 12+, letras e números, símbolo; vazio = 0. */
export function nivelDaSenha(senha: string): number {
  if (senha === '') return 0
  let n = 0
  if (senha.length >= 8) n++
  if (senha.length >= 12) n++
  if (/\d/.test(senha) && /[a-z]/i.test(senha)) n++
  if (/[^\w\s]/.test(senha)) n++
  return Math.max(1, n)
}

export function FormConvite() {
  const router = useRouter()
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [nivel, setNivel] = useState(0)

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await tentar(() => ativar(form))
    if (!r.ok) {
      setEnviando(false)
      setFalha(r)
      return
    }
    router.replace('/admin/mfa')
  }

  const geral = falha !== null && falha.campos === undefined && falha.erro !== 'codigo_incorreto' ? falha : null
  const erroDoCodigo = erroDoCampo(falha, 'codigo') ?? (falha?.erro === 'codigo_incorreto' ? falha.mensagem : null)
  const erroDaSenha = erroDoCampo(falha, 'senha')

  return (
    <section className={px('cartao cartao--grande pilha')} style={g('18px')}>
      <h1>Aceitar o convite</h1>
      <p className={px('suave')}>Use o código de 10 números que chegou no e-mail do convite e crie a sua senha.</p>
      {geral === null ? null : <Aviso tipo="erro">{geral.mensagem}</Aviso>}
      <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviar(e)} noValidate>
        <Campo
          id="email"
          rotulo="E-mail"
          name="email"
          type="email"
          placeholder="nome@baly.com.br"
          autoComplete="username"
          required
          erro={erroDoCampo(falha, 'email')}
        />
        <div className={px('campo')}>
          <label htmlFor="cod">Código do convite</label>
          <input
            className={px('entrada')}
            id="cod"
            name="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            placeholder="0000000000"
            required
            aria-describedby="cod-dica"
            onInput={(e) => {
              e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '')
            }}
          />
          <small id="cod-dica">{rotulosDoSite.confira_o_spam}</small>
        </div>
        {erroDoCodigo === null ? null : <Aviso tipo="erro">{erroDoCodigo}</Aviso>}
        <div className={px('campo', erroDaSenha !== null && 'campo--erro')}>
          <label htmlFor="senha">Crie uma senha</label>
          <input
            className={px('entrada')}
            id="senha"
            name="senha"
            type="password"
            placeholder="Mínimo de 12 caracteres"
            autoComplete="new-password"
            required
            aria-describedby="senha-dica"
            onInput={(e) => {
              setNivel(nivelDaSenha(e.currentTarget.value))
            }}
          />
          <div className={px('medidor')} data-nivel={String(nivel)} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <small id="senha-dica">Use 12 ou mais caracteres, com letras, números e símbolos.</small>
          {erroDaSenha === null ? null : <p className={px('campo__erro')}>{erroDaSenha}</p>}
        </div>
        <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
          Criar senha e continuar
        </button>
      </form>
    </section>
  )
}
