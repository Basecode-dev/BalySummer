'use client'

import Link from 'next/link'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { entrar } from '@/lib/acoes/conta'
import { mensagem, rotulosDoSite } from '@/lib/mensagens'
import { entrarNaArea } from '@/lib/navegacao/area'
import { validarEmail } from '@/lib/validacao/cadastro'
import { tomarAviso } from './avisos.ts'
import { CampoDoSite } from './CampoDoSite.tsx'
import { CampoSenha } from './CampoSenha.tsx'
import { relogio } from './relogio.ts'
import { errosNaTela } from './respostas.ts'
import { useSegundosAte } from './useContagem.ts'
import { ax } from './estilos.ts'

/**
 * Entrar (CONTRATO-TELAS E1; guia do front §6.4), com a marcação da `entrar.html` do colega: só e-mail e senha,
 * "Esqueci a senha", Turnstile (no lugar da caixa "Verificação anti-robô" do mockup) e o botão laranja. Os estados do
 * mockup ("Dados incorretos", "Acesso bloqueado") são os reais: o aviso acima do formulário, com o texto do serviço
 * (a mesma mensagem para qualquer falha de credencial) e, no bloqueio, a contagem pelo `aguarde_s`. Em `ok`, a ação
 * grava a sessão (cookies `HttpOnly`) e leva a `/app`.
 */
export function FormEntrar() {
  const turnstile = useRef<TurnstileControle>(null)
  const [estado, enviar, pendente] = useActionState(entrar, null)
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erros, setErros] = useState<{ email?: string | undefined; senha?: string | undefined }>({})
  const [alerta, setAlerta] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [bloqueadoAte, setBloqueadoAte] = useState<number | null>(null)
  const segundos = useSegundosAte(bloqueadoAte)
  // Login certo: a página recarrega no /app (P-286); o botão fica ocupado até lá.
  const entrando = estado?.ok === true

  useEffect(() => {
    if (tomarAviso() === 'senha_redefinida') setAviso(rotulosDoSite.ok_senha_redefinida)
  }, [])

  useEffect(() => {
    if (estado === null) return
    if (estado.ok) {
      entrarNaArea()
      return
    }
    turnstile.current?.reiniciar()
    const naTela = errosNaTela(estado, ['email', 'senha'])
    setErros(naTela.campos)
    setAlerta(estado.erro === 'entrada_invalida' && Object.keys(naTela.campos).length > 0 ? null : naTela.alerta)
    setAviso(null)
    setBloqueadoAte(
      estado.erro === 'acesso_bloqueado' && estado.aguarde_s !== undefined
        ? Date.now() + estado.aguarde_s * 1000
        : null,
    )
    if (estado.erro === 'credenciais_invalidas') setSenha('')
  }, [estado])

  function aoEnviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const erroDoEmail = validarEmail(email)
    const locais = {
      email: erroDoEmail === null ? undefined : mensagem(erroDoEmail),
      senha: senha === '' ? rotulosDoSite.senha_obrigatoria : undefined,
    }
    if (locais.email !== undefined || locais.senha !== undefined) {
      setErros(locais)
      setAlerta(null)
      return
    }
    setAlerta(null)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      enviar(dados)
    })
  }

  return (
    <>
      {aviso === null ? null : (
        <div className={ax('aviso aviso--ok')} role="status">
          {aviso}
        </div>
      )}
      {alerta === null ? null : (
        <div className={ax('aviso aviso--erro')} role="alert">
          <span>
            {alerta}
            {segundos > 0 ? (
              <>
                {' '}
                Tente de novo em <b>{relogio(segundos)}</b>.
              </>
            ) : null}
          </span>
        </div>
      )}
      <form className={ax('formulario')} onSubmit={aoEnviar} noValidate>
        <CampoDoSite
          rotulo="E-mail"
          nome="email"
          tipo="email"
          autoComplete="email"
          placeholder="voce@email.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (erros.email !== undefined) setErros((v) => ({ ...v, email: undefined }))
          }}
          erro={erros.email}
          maxLength={254}
        />
        <CampoSenha
          rotulo="Senha"
          nome="senha"
          autoComplete="current-password"
          placeholder=""
          valor={senha}
          aoMudar={(v) => {
            setSenha(v)
            if (erros.senha !== undefined) setErros((e) => ({ ...e, senha: undefined }))
          }}
          erro={erros.senha}
        />
        <Link className={ax('formulario__link')} href="/recuperar-senha">
          Esqueci a senha
        </Link>
        <div className={ax('turnstile')}>
          <Turnstile acao="entrar" ref={turnstile} />
        </div>
        <button
          className={ax('botao botao--laranja botao--grande')}
          type="submit"
          disabled={pendente || entrando || segundos > 0}
          aria-busy={pendente || entrando ? true : undefined}
        >
          {pendente || entrando ? rotulosDoSite.enviando : 'Entrar'}
        </button>
        <p className={ax('formulario__rodape')}>
          Ainda não participa? <Link href="/cadastro">Criar conta</Link>
        </p>
      </form>
    </>
  )
}
