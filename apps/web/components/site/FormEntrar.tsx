'use client'

import Link from 'next/link'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { entrar } from '@/lib/acoes/conta'
import { formatarEspera } from '@/lib/formatos/tempo'
import { mensagem, preencher, rotulosDoSite } from '@/lib/mensagens'
import { validarEmail } from '@/lib/validacao/cadastro'
import { tomarAviso } from './avisos.ts'
import { CampoSenha } from './CampoSenha.tsx'
import { errosNaTela } from './respostas.ts'
import { useSegundosAte } from './useContagem.ts'
import estilos from './acesso.module.css'

/**
 * Entrar (CONTRATO-TELAS E1; guia do front §6.4): só e-mail e senha, Turnstile, "Esqueci minha senha". A mesma
 * mensagem para qualquer falha de credencial; bloqueio com contagem pelo `aguarde_s`. Em `ok`, a ação grava a sessão
 * (cookies `HttpOnly`) e leva a `/app`.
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

  useEffect(() => {
    if (tomarAviso() === 'senha_redefinida') setAviso(rotulosDoSite.ok_senha_redefinida)
  }, [])

  useEffect(() => {
    if (estado === null) return
    turnstile.current?.reiniciar()
    if (estado.ok) return
    const naTela = errosNaTela(estado, ['email', 'senha'])
    setErros(naTela.campos)
    setAlerta(naTela.alerta)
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
      setAlerta(mensagem('entrada_invalida'))
      return
    }
    setAlerta(null)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      enviar(dados)
    })
  }

  return (
    <form className={estilos.formulario} onSubmit={aoEnviar} noValidate>
      {aviso === null ? null : <Alerta tipo="ok">{aviso}</Alerta>}
      {alerta === null ? null : (
        <Alerta tipo="erro">
          {alerta}
          {segundos > 0 ? ` ${preencher(rotulosDoSite.aguarde_o_bloqueio, { tempo: formatarEspera(segundos) })}` : null}
        </Alerta>
      )}
      <Campo
        rotulo="E-mail"
        nome="email"
        tipo="email"
        autoComplete="email"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value)
          if (erros.email !== undefined) setErros((v) => ({ ...v, email: undefined }))
        }}
        erro={erros.email ?? null}
        maxLength={254}
      />
      <CampoSenha
        rotulo="Senha"
        nome="senha"
        autoComplete="current-password"
        valor={senha}
        aoMudar={(v) => {
          setSenha(v)
          if (erros.senha !== undefined) setErros((e) => ({ ...e, senha: undefined }))
        }}
        erro={erros.senha}
      />
      <Link className={estilos.linkDireita} href="/recuperar-senha">
        Esqueci minha senha
      </Link>
      <p className={estilos.aviso}>{mensagem('acesso_bloqueado')}</p>
      <Turnstile acao="entrar" ref={turnstile} />
      <Botao type="submit" variante="destaque" bloco carregando={pendente} disabled={segundos > 0}>
        {pendente ? rotulosDoSite.enviando : 'Entrar'}
      </Botao>
      <p className={estilos.rodapeDoFormulario}>
        Ainda não tem conta? <Link href="/cadastro">Cadastre-se</Link>
      </p>
    </form>
  )
}
