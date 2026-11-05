'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { entrar, entrarTotp } from '@/lib/acoes/equipe'
import { Aviso } from './Aviso.tsx'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { erroDoCampo, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/entrar` (Q1 e Q2), portada 1:1 do `admin-entrar.html` do colega. Passo 1: e-mail, senha e Turnstile
 * (`admin_entrar`, no lugar do quadro de exemplo), com resposta única para quem não é da equipe. Passo 2: o código do
 * autenticador. Depois do TOTP, `/admin` leva à primeira tela de `eu.telas`; sem autenticador cadastrado,
 * `/admin/mfa`. O passo fica só na memória da página (recarregar volta ao passo 1).
 */
type Passo = 'senha' | 'totp'

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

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

  return (
    <section className={px('cartao cartao--grande pilha')} style={g('18px')}>
      <h1>Entrar no painel</h1>
      <div className={px('pilha')} style={g('18px')}>
        <ol className={px('passos')} style={{ '--n': '2' } as CSSProperties}>
          <li aria-current={passo === 'senha' ? 'step' : undefined} data-feito={passo === 'totp' ? '' : undefined}>
            <span>E-mail e senha</span>
          </li>
          <li aria-current={passo === 'totp' ? 'step' : undefined}>
            <span>Autenticador</span>
          </li>
        </ol>
        {passo === 'senha' ? (
          <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviarSenha(e)} noValidate>
            {mensagemGeral === null ? null : <Aviso tipo="erro">{mensagemGeral}</Aviso>}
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
            <Campo
              id="senha"
              rotulo="Senha"
              name="senha"
              type="password"
              autoComplete="current-password"
              required
              erro={erroDoCampo(falha, 'senha')}
            />
            <Turnstile
              acao="admin_entrar"
              {...(nonce === undefined ? {} : { nonce })}
              ref={turnstile}
              aoMudar={setToken}
            />
            <button className={px('botao botao--bloco')} type="submit" disabled={enviando || token === null}>
              Continuar
            </button>
            <Link className={px('peq')} href="/recuperar-senha">
              Esqueci a senha
            </Link>
          </form>
        ) : (
          <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviarTotp(e)} noValidate>
            <h2 className={px('sr')}>Autenticador</h2>
            <p className={px('suave')}>
              Digite o código de 6 números do seu aplicativo autenticador. A sessão vale por até 8 horas.
            </p>
            <input
              className={px('entrada codigo')}
              name="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              aria-label="Código do autenticador"
              aria-invalid={falha === null ? undefined : true}
              required
              autoFocus
              onInput={(e) => {
                e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '')
              }}
            />
            {falha === null ? null : <Aviso tipo="erro">{erroDoCampo(falha, 'totp') ?? falha.mensagem}</Aviso>}
            <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
              Entrar
            </button>
            <div className={px('linha entre peq')}>
              <button
                className={px('botao botao--texto')}
                type="button"
                onClick={() => {
                  setFalha(null)
                  setPasso('senha')
                }}
              >
                Voltar
              </button>
              <Link href="/admin/mfa">Primeiro acesso? Cadastrar autenticador</Link>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}
