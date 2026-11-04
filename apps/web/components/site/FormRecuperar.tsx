'use client'

import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import ui from '@/components/ui/ui.module.css'
import { classes } from '@/components/ui/classes'
import { recuperarSenha, redefinirSenha } from '@/lib/acoes/conta'
import { normalizarCodigo } from '@/lib/formatos/mascaras'
import { instanteDe } from '@/lib/formatos/tempo'
import { mensagem, preencher, rotulosDoSite } from '@/lib/mensagens'
import { validarCodigo, validarEmail, validarSenha } from '@/lib/validacao/cadastro'
import { deixarAviso } from './avisos.ts'
import { CampoSenha } from './CampoSenha.tsx'
import { errosNaTela } from './respostas.ts'
import { useSegundosAte } from './useContagem.ts'
import estilos from './acesso.module.css'

/**
 * Recuperar a senha em duas etapas na mesma página (CONTRATO-TELAS E2 e E3; guia do front §6.4):
 * 1. e-mail + Turnstile → `recuperarSenha` (resposta sempre igual, exista a conta ou não);
 * 2. código + senha nova, sem Turnstile → `redefinirSenha`; o servidor encerra todas as sessões, a ação apaga os
 *    cookies deste navegador e a tela vai ao `/entrar` com a confirmação.
 * O e-mail fica no estado do componente entre as etapas, nunca na URL.
 */
type Erros = Partial<Record<'email' | 'codigo' | 'senha', string | undefined>>

export function FormRecuperar() {
  const router = useRouter()
  const turnstile = useRef<TurnstileControle>(null)
  const [pedido, pedir, pedindo] = useActionState(recuperarSenha, null)
  const [troca, trocar, trocando] = useActionState(redefinirSenha, null)
  const [etapa, setEtapa] = useState<'email' | 'codigo'>('email')
  const [email, setEmail] = useState('')
  const [codigo, setCodigo] = useState('')
  const [senha, setSenha] = useState('')
  const [erros, setErros] = useState<Erros>({})
  const [alerta, setAlerta] = useState<string | null>(null)
  const [reenviarEm, setReenviarEm] = useState<number | null>(null)
  const segundos = useSegundosAte(reenviarEm)

  useEffect(() => {
    if (pedido === null) return
    turnstile.current?.reiniciar()
    if (pedido.ok) {
      setReenviarEm(instanteDe(pedido.dados.reenviar_em))
      setAlerta(null)
      setErros({})
      setEtapa('codigo')
      return
    }
    if (pedido.aguarde_s !== undefined) setReenviarEm(Date.now() + pedido.aguarde_s * 1000)
    const naTela = errosNaTela(pedido, ['email'])
    setErros(naTela.campos)
    setAlerta(naTela.alerta)
  }, [pedido])

  useEffect(() => {
    if (troca === null) return
    if (troca.ok) {
      deixarAviso('senha_redefinida')
      router.replace('/entrar')
      return
    }
    const naTela = errosNaTela(troca, ['codigo', 'senha'], { codigo_incorreto: 'codigo', codigo_invalidado: 'codigo' })
    setErros(naTela.campos)
    setAlerta(naTela.alerta)
  }, [troca, router])

  function aoPedir(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const erro = validarEmail(email)
    if (erro !== null) {
      setErros({ email: mensagem(erro) })
      return
    }
    setAlerta(null)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      pedir(dados)
    })
  }

  function aoTrocar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const erroDoCodigo = validarCodigo(codigo)
    const erroDaSenha = validarSenha(senha)
    if (erroDoCodigo !== null || erroDaSenha !== null) {
      setErros({
        codigo: erroDoCodigo === null ? undefined : mensagem(erroDoCodigo),
        senha: erroDaSenha === null ? undefined : mensagem(erroDaSenha),
      })
      setAlerta(mensagem('entrada_invalida'))
      return
    }
    setAlerta(null)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      trocar(dados)
    })
  }

  function voltarAoEmail() {
    setEtapa('email')
    setCodigo('')
    setSenha('')
    setErros({})
    setAlerta(null)
  }

  if (etapa === 'email') {
    return (
      <form className={estilos.formulario} onSubmit={aoPedir} noValidate>
        {alerta === null ? null : <Alerta tipo="erro">{alerta}</Alerta>}
        <Campo
          rotulo="E-mail da conta"
          nome="email"
          tipo="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (erros.email !== undefined) setErros({})
          }}
          erro={erros.email ?? null}
          maxLength={254}
        />
        <Turnstile acao="recuperar" ref={turnstile} />
        <Botao type="submit" variante="destaque" bloco carregando={pedindo} disabled={segundos > 0}>
          {segundos > 0 ? preencher(rotulosDoSite.reenviar_em, { s: segundos }) : 'Enviar código'}
        </Botao>
        <div className={estilos.acoesEmLinha}>
          <Botao
            variante="texto"
            onClick={() => {
              const erro = validarEmail(email)
              if (erro === null) {
                setEtapa('codigo')
                setAlerta(null)
              } else setErros({ email: mensagem(erro) })
            }}
          >
            {rotulosDoSite.ja_tenho_codigo}
          </Botao>
        </div>
      </form>
    )
  }

  return (
    <form className={estilos.formulario} onSubmit={aoTrocar} noValidate>
      <Alerta tipo="info">
        {rotulosDoSite.recuperar_enviado} {rotulosDoSite.codigo_validade}
      </Alerta>
      {alerta === null ? null : <Alerta tipo="erro">{alerta}</Alerta>}
      <input type="hidden" name="email" value={email} />
      <p className={estilos.aviso}>E-mail: {email}</p>
      <div className={ui.campo}>
        <label htmlFor="campo-codigo" className={ui.rotulo}>
          Código de 10 dígitos
        </label>
        <input
          id="campo-codigo"
          name="codigo"
          className={classes(ui.entrada, estilos.codigo)}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={codigo}
          onChange={(e) => {
            setCodigo(normalizarCodigo(e.target.value))
            if (erros.codigo !== undefined) setErros((v) => ({ ...v, codigo: undefined }))
          }}
          aria-invalid={erros.codigo === undefined ? undefined : true}
          aria-describedby={erros.codigo === undefined ? undefined : 'campo-codigo-erro'}
        />
        {erros.codigo === undefined ? null : (
          <p id="campo-codigo-erro" className={ui.erroDoCampo}>
            {erros.codigo}
          </p>
        )}
      </div>
      <CampoSenha
        rotulo="Senha nova"
        nome="senha"
        autoComplete="new-password"
        valor={senha}
        aoMudar={(v) => {
          setSenha(v)
          if (erros.senha !== undefined) setErros((e) => ({ ...e, senha: undefined }))
        }}
        erro={erros.senha}
        comMedidor
        dica={rotulosDoSite.regra_da_senha}
      />
      <Botao type="submit" variante="destaque" bloco carregando={trocando}>
        {trocando ? rotulosDoSite.enviando : 'Redefinir senha'}
      </Botao>
      <div className={estilos.acoesEmLinha}>
        <Botao variante="texto" onClick={voltarAoEmail}>
          {rotulosDoSite.outro_codigo}
        </Botao>
      </div>
    </form>
  )
}
