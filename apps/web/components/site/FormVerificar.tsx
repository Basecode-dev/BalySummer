'use client'

import Link from 'next/link'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { confirmarCadastro, reenviarCodigo } from '@/lib/acoes/conta'
import { tomar } from '@/lib/estado'
import { normalizarCodigo } from '@/lib/formatos/mascaras'
import { instanteDe } from '@/lib/formatos/tempo'
import { mensagem, preencher, rotulosDoSite } from '@/lib/mensagens'
import { entrarNaArea } from '@/lib/navegacao/area'
import { validarCodigo } from '@/lib/validacao/cadastro'
import { CampoDoSite } from './CampoDoSite.tsx'
import { botaoDoPedido, errosNaTela, recusaDoPedido } from './respostas.ts'
import type { EsperaNaTela } from './respostas.ts'
import { TextoComEspera } from './TextoComEspera.tsx'
import { useSegundosAte } from './useContagem.ts'
import { ax } from './estilos.ts'

/**
 * Verificação do e-mail (CONTRATO-TELAS V1 e V2; guia do front §6.3), com a marcação da `verificar.html` do colega. O
 * token do cadastro está no cookie `HttpOnly` (a ação o lê); daqui só vai o código. Campo único de 10 dígitos,
 * `one-time-code`, aceita colar (tira o que não é número antes de cortar em 10) e envia sozinho ao completar. Estados
 * do mockup, agora reais: código incorreto/expirado/5 erros embaixo do campo; cadastro expirado no aviso, com o link
 * para começar de novo. O "Reenviar" espera o `reenviar_em` e leva o Turnstile (o mockup não tem a caixa ali, mas o
 * serviço exige). Em `ok`, a ação grava a sessão e leva a `/app`.
 */
export function FormVerificar() {
  const formulario = useRef<HTMLFormElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [estado, confirmar, confirmando] = useActionState(confirmarCadastro, null)
  // Código certo: a página recarrega no /app (P-286); o formulário fica ocupado até lá.
  const entrando = estado?.ok === true
  const [reenvio, reenviar, reenviando] = useActionState(reenviarCodigo, null)
  const [email, setEmail] = useState<string | null>(null)
  const [reenviarEm, setReenviarEm] = useState<number | null>(null)
  const [codigo, setCodigo] = useState('')
  const [ultimoEnviado, setUltimoEnviado] = useState<string | null>(null)
  const [erroDoCodigo, setErroDoCodigo] = useState<string | null>(null)
  const [alerta, setAlerta] = useState<{ texto: string; expirado: boolean } | null>(null)
  const segundos = useSegundosAte(reenviarEm)
  // S-30 (P-382): o limite dos reenvios vai ao aviso, com quanto falta, e segura o botão (não mais "Reenviar em 43000s").
  const [espera, setEspera] = useState<EsperaNaTela | null>(null)
  const segundosDaEspera = useSegundosAte(espera?.ate ?? null)

  // O e-mail mascarado e o prazo vêm do cadastro pela passagem em memória; recarregou, fica o texto genérico.
  useEffect(() => {
    const passagem = tomar('cadastro')
    if (passagem === null) return
    setEmail(passagem.email)
    setReenviarEm(instanteDe(passagem.reenviar_em))
  }, [])

  useEffect(() => {
    if (estado === null) return
    if (estado.ok) {
      entrarNaArea()
      return
    }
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
      setEspera(null)
      return
    }
    const recusa = recusaDoPedido(reenvio)
    setEspera(recusa.espera)
    if (recusa.reenviarEm !== null) setReenviarEm(recusa.reenviarEm)
    if (recusa.espera !== null) setAlerta(null)
    else if (reenvio.erro !== 'aguarde_reenvio') {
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

  const botao = botaoDoPedido(segundos, segundosDaEspera, reenviando)

  return (
    <>
      <p>
        Enviamos um código de <b>10 números</b> para <b>{email ?? 'o seu e-mail'}</b>. Ele vale por 10 minutos.
      </p>
      <form ref={formulario} className={ax('formulario')} onSubmit={aoEnviar} noValidate>
        <CampoDoSite
          rotulo="Código de confirmação"
          nome="codigo"
          codigo
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="0000000000"
          value={codigo}
          onChange={(e) => {
            const valor = normalizarCodigo(e.target.value)
            setCodigo(valor)
            if (erroDoCodigo !== null) setErroDoCodigo(null)
            // Completo e diferente do último enviado: envia sozinho.
            if (valor.length === 10 && valor !== ultimoEnviado && !confirmando && !entrando) enviarCodigo(valor)
          }}
          erro={erroDoCodigo}
          erroAntesDaDica
          dica={`${rotulosDoSite.confira_o_spam} Dica: cole o código direto no campo.`}
        />
        {reenvio?.ok === true && alerta === null ? (
          <div className={ax('aviso aviso--ok')} role="status">
            {rotulosDoSite.codigo_reenviado}
          </div>
        ) : null}
        {alerta === null ? (
          espera !== null && segundosDaEspera > 0 ? (
            <div className={ax('aviso aviso--erro')} role="alert">
              <TextoComEspera key={espera.ate} texto={espera.texto} segundos={segundosDaEspera} ate={espera.ate} />
            </div>
          ) : null
        ) : (
          <div className={ax('aviso aviso--erro')} role="alert">
            <span>
              {alerta.texto}
              {alerta.expirado ? (
                <>
                  {' '}
                  <Link href="/cadastro">Comece de novo</Link>.
                </>
              ) : null}
            </span>
          </div>
        )}
        <button
          className={ax('botao botao--laranja botao--grande')}
          type="submit"
          disabled={confirmando || entrando}
          aria-busy={confirmando || entrando ? true : undefined}
        >
          {confirmando || entrando ? rotulosDoSite.enviando : 'Confirmar'}
        </button>
      </form>
      <form className={ax('reenviar')} onSubmit={aoReenviar} noValidate>
        <span>Não recebeu?</span>
        <button className={ax('botao-texto')} type="submit" disabled={botao.desabilitado}>
          {botao.contagem !== null
            ? preencher(rotulosDoSite.reenviar_em, { s: botao.contagem })
            : rotulosDoSite.reenviar_codigo}
        </button>
        <div className={ax('turnstile')}>
          <Turnstile acao="reenviar_codigo" ref={turnstile} />
        </div>
      </form>
      <p className={ax('formulario__rodape')}>60 segundos entre reenvios, até 3 por hora.</p>
      {/* S-30 (03/12): a saída aparece sempre, sem depender do estado da conta (P-385 l). */}
      <p className={ax('formulario__rodape')}>
        Já tem conta? <Link href="/entrar">Entrar</Link> · <Link href="/recuperar-senha">Esqueci a senha</Link>
      </p>
    </>
  )
}
