'use client'

import Link from 'next/link'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import ui from '@/components/ui/ui.module.css'
import { classes } from '@/components/ui/classes'
import { confirmarCadastro, reenviarCodigo } from '@/lib/acoes/conta'
import { tomar } from '@/lib/estado'
import { normalizarCodigo } from '@/lib/formatos/mascaras'
import { instanteDe } from '@/lib/formatos/tempo'
import { mensagem, preencher, rotulosDoSite } from '@/lib/mensagens'
import { validarCodigo } from '@/lib/validacao/cadastro'
import { errosNaTela } from './respostas.ts'
import { useSegundosAte } from './useContagem.ts'
import estilos from './acesso.module.css'

/**
 * Verificação do e-mail (CONTRATO-TELAS V1 e V2; guia do front §6.3). O token do cadastro está no cookie `HttpOnly`
 * (a ação o lê); daqui só vai o código. Campo único de 10 dígitos, `one-time-code`, aceita colar (tira o que não é
 * número antes de cortar em 10) e envia sozinho ao completar. Sem Turnstile no código; o "Reenviar" tem, e espera o
 * `reenviar_em`. Em `ok`, a ação grava a sessão e leva a `/app`.
 */
export function FormVerificar() {
  const formulario = useRef<HTMLFormElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [estado, confirmar, confirmando] = useActionState(confirmarCadastro, null)
  const [reenvio, reenviar, reenviando] = useActionState(reenviarCodigo, null)
  const [email, setEmail] = useState<string | null>(null)
  const [reenviarEm, setReenviarEm] = useState<number | null>(null)
  const [codigo, setCodigo] = useState('')
  const [ultimoEnviado, setUltimoEnviado] = useState<string | null>(null)
  const [erroDoCodigo, setErroDoCodigo] = useState<string | null>(null)
  const [alerta, setAlerta] = useState<{ texto: string; expirado: boolean } | null>(null)
  const segundos = useSegundosAte(reenviarEm)

  // O e-mail mascarado e o prazo vêm do cadastro pela passagem em memória; recarregou, fica o texto genérico.
  useEffect(() => {
    const passagem = tomar('cadastro')
    if (passagem === null) return
    setEmail(passagem.email)
    setReenviarEm(instanteDe(passagem.reenviar_em))
  }, [])

  useEffect(() => {
    if (estado === null || estado.ok) return
    const naTela = errosNaTela(estado, ['codigo'], { codigo_incorreto: 'codigo', codigo_invalidado: 'codigo' })
    setErroDoCodigo(naTela.campos.codigo ?? null)
    setAlerta(naTela.alerta === null ? null : { texto: naTela.alerta, expirado: estado.erro === 'cadastro_expirado' })
    formulario.current?.querySelector<HTMLInputElement>('input[name="codigo"]')?.focus()
  }, [estado])

  useEffect(() => {
    if (reenvio === null) return
    turnstile.current?.reiniciar()
    if (reenvio.ok) {
      setReenviarEm(instanteDe(reenvio.dados.reenviar_em))
      setAlerta(null)
      return
    }
    if (reenvio.aguarde_s !== undefined) setReenviarEm(Date.now() + reenvio.aguarde_s * 1000)
    if (reenvio.erro !== 'aguarde_reenvio') {
      setAlerta({ texto: reenvio.mensagem, expirado: reenvio.erro === 'cadastro_expirado' })
    }
  }, [reenvio])

  function enviarCodigo(valor: string) {
    const erro = validarCodigo(valor)
    if (erro !== null) {
      setErroDoCodigo(mensagem(erro))
      return
    }
    setUltimoEnviado(valor)
    setErroDoCodigo(null)
    setAlerta(null)
    const dados = new FormData()
    dados.set('codigo', valor)
    startTransition(() => {
      confirmar(dados)
    })
  }

  function aoEnviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    enviarCodigo(codigo)
  }

  function aoReenviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      reenviar(dados)
    })
  }

  const destino =
    email === null ? rotulosDoSite.codigo_enviado_generico : preencher(rotulosDoSite.codigo_enviado_para, { email })
  const podeReenviar = segundos === 0 && !reenviando

  return (
    <div className={estilos.formulario}>
      <p>
        {destino} {rotulosDoSite.codigo_validade}
      </p>
      {reenvio?.ok === true ? <Alerta tipo="ok">{rotulosDoSite.codigo_reenviado}</Alerta> : null}
      {alerta === null ? null : (
        <Alerta tipo="erro">
          {alerta.texto}
          {alerta.expirado ? (
            <>
              {' '}
              <Link href="/cadastro">{rotulosDoSite.cadastrar_de_novo}</Link>
            </>
          ) : null}
        </Alerta>
      )}
      <form ref={formulario} className={estilos.formulario} onSubmit={aoEnviar} noValidate>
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
              const valor = normalizarCodigo(e.target.value)
              setCodigo(valor)
              if (erroDoCodigo !== null) setErroDoCodigo(null)
              // Completo e diferente do último enviado: envia sozinho.
              if (valor.length === 10 && valor !== ultimoEnviado && !confirmando) enviarCodigo(valor)
            }}
            aria-invalid={erroDoCodigo === null ? undefined : true}
            aria-describedby={erroDoCodigo === null ? undefined : 'campo-codigo-erro'}
          />
          {erroDoCodigo === null ? null : (
            <p id="campo-codigo-erro" className={ui.erroDoCampo}>
              {erroDoCodigo}
            </p>
          )}
        </div>
        <Botao type="submit" variante="destaque" bloco carregando={confirmando}>
          {confirmando ? rotulosDoSite.enviando : 'Confirmar'}
        </Botao>
      </form>
      <form className={estilos.reenviar} onSubmit={aoReenviar} noValidate>
        <p className={estilos.aviso}>{rotulosDoSite.nao_recebeu}</p>
        <Turnstile acao="reenviar_codigo" ref={turnstile} />
        <div className={estilos.acoesEmLinha}>
          <Botao type="submit" variante="contorno" disabled={!podeReenviar} carregando={reenviando}>
            {segundos > 0 ? preencher(rotulosDoSite.reenviar_em, { s: segundos }) : rotulosDoSite.reenviar_codigo}
          </Botao>
        </div>
      </form>
    </div>
  )
}
