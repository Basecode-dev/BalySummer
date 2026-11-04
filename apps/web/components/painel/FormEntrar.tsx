'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { entrar, entrarTotp } from '@/lib/acoes/equipe'
import { rotulosDoPainel } from '@/lib/mensagens'
import estilos from './painel.module.css'
import { erroDoCampo, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/entrar` (Q1 e Q2). Passo 1: e-mail, senha e Turnstile (`admin_entrar`), com resposta única para quem não é
 * da equipe. Passo 2: o código do autenticador. Depois do TOTP, `/admin` leva à primeira tela de `eu.telas`; sem
 * autenticador cadastrado, `/admin/mfa`. O passo fica só na memória da página (recarregar volta ao passo 1).
 */
type Passo = 'senha' | 'totp'

export function FormEntrar({ nonce }: { readonly nonce: string | undefined }) {
  const router = useRouter()
  const turnstile = useRef<TurnstileControle>(null)
  const [passo, setPasso] = useState<Passo>('senha')
  const [token, setToken] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function enviarSenha(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await tentar(() => entrar(form))
    // O token do Turnstile é de uso único: reinicia com sucesso ou não.
    turnstile.current?.reiniciar()
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    if (r.dados.proximo === 'cadastrar_totp') {
      router.replace('/admin/mfa')
      return
    }
    setPasso('totp')
  }

  async function enviarTotp(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await tentar(() => entrarTotp(form))
    if (!r.ok) {
      setEnviando(false)
      setFalha(r)
      // Sessão do passo 1 encerrada: volta ao começo.
      if (r.erro === 'sessao_encerrada' || r.erro === 'nao_autenticado') setPasso('senha')
      return
    }
    router.replace('/admin')
  }

  const mensagemGeral = falha !== null && falha.campos === undefined ? falha.mensagem : null

  if (passo === 'totp') {
    return (
      <form className={estilos.pilha} onSubmit={(e) => void enviarTotp(e)} noValidate>
        <h1>{rotulosDoPainel.codigo_do_autenticador}</h1>
        <p className={estilos.suave}>{rotulosDoPainel.dica_totp}</p>
        {mensagemGeral === null ? null : <Alerta tipo="erro">{mensagemGeral}</Alerta>}
        <Campo
          rotulo="Código de 6 números"
          nome="totp"
          autoComplete="one-time-code"
          inputMode="numeric"
          required
          autoFocus
          erro={erroDoCampo(falha, 'totp')}
        />
        <Botao type="submit" bloco carregando={enviando}>
          {rotulosDoPainel.entrar_no_painel}
        </Botao>
        <Botao
          variante="texto"
          onClick={() => {
            setFalha(null)
            setPasso('senha')
          }}
        >
          {rotulosDoPainel.voltar}
        </Botao>
      </form>
    )
  }

  return (
    <form className={estilos.pilha} onSubmit={(e) => void enviarSenha(e)} noValidate>
      <h1>{rotulosDoPainel.entrar_titulo}</h1>
      <p className={estilos.suave}>{rotulosDoPainel.entrar_dica}</p>
      {mensagemGeral === null ? null : <Alerta tipo="erro">{mensagemGeral}</Alerta>}
      <Campo
        rotulo="E-mail"
        nome="email"
        tipo="email"
        autoComplete="username"
        required
        erro={erroDoCampo(falha, 'email')}
      />
      <Campo
        rotulo="Senha"
        nome="senha"
        tipo="password"
        autoComplete="current-password"
        required
        erro={erroDoCampo(falha, 'senha')}
      />
      <Turnstile acao="admin_entrar" {...(nonce === undefined ? {} : { nonce })} ref={turnstile} aoMudar={setToken} />
      <Botao type="submit" bloco carregando={enviando} disabled={token === null}>
        {rotulosDoPainel.continuar}
      </Botao>
      <p className={estilos.peq}>
        <Link href="/recuperar-senha">{rotulosDoPainel.esqueci_a_senha}</Link>
      </p>
    </form>
  )
}
