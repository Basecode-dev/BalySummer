'use client'

import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { recuperarSenha, redefinirSenha } from '@/lib/acoes/conta'
import { normalizarCodigo } from '@/lib/formatos/mascaras'
import { instanteDe } from '@/lib/formatos/tempo'
import { mensagem, preencher, rotulosDoSite } from '@/lib/mensagens'
import { validarCodigo, validarEmail, validarSenha } from '@/lib/validacao/cadastro'
import { deixarAviso } from './avisos.ts'
import { CampoDoSite } from './CampoDoSite.tsx'
import { CampoSenha } from './CampoSenha.tsx'
import { botaoDoPedido, doMesmoEmail, errosNaTela, recusaDoPedido } from './respostas.ts'
import type { EsperaNaTela } from './respostas.ts'
import { TextoComEspera } from './TextoComEspera.tsx'
import { useSegundosAte } from './useContagem.ts'
import { ax } from './estilos.ts'

/**
 * Recuperar a senha em duas etapas na mesma página (CONTRATO-TELAS E2 e E3; guia do front §6.4), com a marcação da
 * `recuperar-senha.html` do colega (etapas "Pedir código" e "Nova senha"):
 * 1. e-mail + Turnstile → `recuperarSenha` (resposta sempre igual, exista a conta ou não);
 * 2. e-mail, código e senha nova, sem Turnstile → `redefinirSenha`; o servidor encerra todas as sessões, a ação apaga
 *    os cookies deste navegador e a tela vai ao `/entrar` com a confirmação.
 * Estados do mockup, agora reais: código incorreto/expirado embaixo do código; senha fraca embaixo da senha. O e-mail
 * fica no estado do componente entre as etapas, nunca na URL.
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
  // S-30 (P-382): o limite dos códigos vai ao aviso, com quanto falta, e segura o botão.
  const [espera, setEspera] = useState<EsperaNaTela | null>(null)
  const segundosDaEspera = useSegundosAte(espera?.ate ?? null)
  // A espera e os 60 s são da caixa de e-mail do pedido: com outro e-mail no campo, nada trava (o servidor conta por
  // e-mail), nem quando a resposta chega depois da troca.
  const [emailDoPedido, setEmailDoPedido] = useState<string | null>(null)
  const mesmoEmail = doMesmoEmail(emailDoPedido, email)

  useEffect(() => {
    if (pedido === null) return
    turnstile.current?.reiniciar()
    if (pedido.ok) {
      setReenviarEm(instanteDe(pedido.dados.reenviar_em))
      setAlerta(null)
      setEspera(null)
      setErros({})
      setEtapa('codigo')
      return
    }
    const recusa = recusaDoPedido(pedido)
    setEspera(recusa.espera)
    if (recusa.reenviarEm !== null) setReenviarEm(recusa.reenviarEm)
    const naTela = errosNaTela(pedido, ['email'])
    setErros(naTela.campos)
    setAlerta(
      recusa.espera !== null || (pedido.erro === 'entrada_invalida' && naTela.alerta === pedido.mensagem)
        ? null
        : naTela.alerta,
    )
  }, [pedido])

  useEffect(() => {
    if (troca === null) return
    if (troca.ok) {
      deixarAviso('senha_redefinida')
      router.replace('/entrar')
      return
    }
    const naTela = errosNaTela(troca, ['email', 'codigo', 'senha'], {
      codigo_incorreto: 'codigo',
      codigo_invalidado: 'codigo',
    })
    setErros(naTela.campos)
    setAlerta(troca.erro === 'entrada_invalida' && naTela.alerta === troca.mensagem ? null : naTela.alerta)
  }, [troca, router])

  function aoPedir(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const erro = validarEmail(email)
    if (erro !== null) {
      setErros({ email: mensagem(erro) })
      return
    }
    setAlerta(null)
    setEmailDoPedido(email)
    const dados = new FormData(evento.currentTarget)
    startTransition(() => {
      pedir(dados)
    })
  }

  function aoTrocar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const erroDoEmail = validarEmail(email)
    const erroDoCodigo = validarCodigo(codigo)
    const erroDaSenha = validarSenha(senha)
    if (erroDoEmail !== null || erroDoCodigo !== null || erroDaSenha !== null) {
      setErros({
        email: erroDoEmail === null ? undefined : mensagem(erroDoEmail),
        codigo: erroDoCodigo === null ? undefined : mensagem(erroDoCodigo),
        senha: erroDaSenha === null ? undefined : mensagem(erroDaSenha),
      })
      setAlerta(null)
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

  const botao = botaoDoPedido(mesmoEmail ? segundos : 0, mesmoEmail ? segundosDaEspera : 0, pedindo)
  const aviso =
    alerta !== null ? (
      <div className={ax('aviso aviso--erro')} role="alert">
        {alerta}
      </div>
    ) : espera !== null && mesmoEmail && segundosDaEspera > 0 ? (
      <div className={ax('aviso aviso--erro')} role="alert">
        <TextoComEspera key={espera.ate} texto={espera.texto} segundos={segundosDaEspera} ate={espera.ate} />
      </div>
    ) : null

  return (
    <div className={ax('comEtapas')}>
      <ol className={ax('etapas')}>
        <li className={ax(etapa === 'email' ? 'atual' : 'feita')} aria-current={etapa === 'email' ? 'step' : undefined}>
          <span>1</span>Pedir código
        </li>
        <li className={ax(etapa === 'codigo' ? 'atual' : '')} aria-current={etapa === 'codigo' ? 'step' : undefined}>
          <span>2</span>Nova senha
        </li>
      </ol>
      {etapa === 'email' ? (
        <form className={ax('formulario')} onSubmit={aoPedir} noValidate>
          {aviso}
          <CampoDoSite
            rotulo="E-mail da conta"
            nome="email"
            tipo="email"
            autoComplete="email"
            placeholder="voce@email.com"
            dica="Se houver uma conta com este e-mail, enviamos um código."
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (erros.email !== undefined) setErros({})
            }}
            erro={erros.email}
            maxLength={254}
          />
          <div className={ax('turnstile')}>
            <Turnstile acao="recuperar" ref={turnstile} />
          </div>
          <button
            className={ax('botao botao--laranja botao--grande')}
            type="submit"
            disabled={botao.desabilitado}
            aria-busy={pedindo ? true : undefined}
          >
            {botao.contagem !== null
              ? preencher(rotulosDoSite.reenviar_em, { s: botao.contagem })
              : pedindo
                ? rotulosDoSite.enviando
                : 'Enviar código'}
          </button>
        </form>
      ) : (
        <form className={ax('formulario')} onSubmit={aoTrocar} noValidate>
          {aviso}
          <CampoDoSite
            rotulo="E-mail"
            nome="email"
            tipo="email"
            autoComplete="email"
            placeholder=""
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (erros.email !== undefined) setErros((v) => ({ ...v, email: undefined }))
            }}
            erro={erros.email}
            maxLength={254}
          />
          <CampoDoSite
            rotulo="Código de 10 números"
            nome="codigo"
            codigo
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="0000000000"
            value={codigo}
            onChange={(e) => {
              setCodigo(normalizarCodigo(e.target.value))
              if (erros.codigo !== undefined) setErros((v) => ({ ...v, codigo: undefined }))
            }}
            erro={erros.codigo}
            dica={rotulosDoSite.confira_o_spam}
          />
          <CampoSenha
            rotulo="Nova senha"
            nome="senha"
            autoComplete="new-password"
            placeholder="Mínimo de 8 caracteres"
            valor={senha}
            aoMudar={(v) => {
              setSenha(v)
              if (erros.senha !== undefined) setErros((e) => ({ ...e, senha: undefined }))
            }}
            erro={erros.senha}
            comMedidor
          />
          <button
            className={ax('botao botao--laranja botao--grande')}
            type="submit"
            disabled={trocando}
            aria-busy={trocando ? true : undefined}
          >
            {trocando ? rotulosDoSite.enviando : 'Salvar nova senha'}
          </button>
          <button className={ax('botao-texto')} type="button" onClick={voltarAoEmail}>
            Voltar
          </button>
        </form>
      )}
    </div>
  )
}
