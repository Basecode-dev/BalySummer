'use client'

import { useCallback, useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaLgpdVer } from '@baly/core/admin'
import { excluirLgpd, liberarLgpd, responderLgpd } from '@/lib/acoes/lgpd'
import {
  confirmaProtocolo,
  mostraAtendimento,
  pedidoMudou,
  textoDaLiberacao,
  textoDoResultadoDaExclusao,
} from '@/lib/lgpd/gestao'
import type { MotivoDaRespostaNaTela } from '@/lib/lgpd/gestao'
import { preencher, rotulosDaLgpd as r } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { seloDoResgate } from './statusDoResgate.ts'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * O atendimento do pedido LGPD pela gestão (S-10, 12/11), no padrão das decisões do painel (`Folha` + `useAcao` +
 * toast): **Liberar a cópia** (acesso pendente), **Excluir os dados** (exclusão pendente sem trava; o botão só habilita
 * com o protocolo digitado), **Responder sem atender** (exclusão pendente, motivo da lista fixa) e **Encerrar o acesso**
 * (exclusão feita cujo login ainda não foi encerrado: repete a exclusão, que conclui o que faltou). Quais aparecem vem
 * do `acoes` do núcleo; o banco recusa de novo, sob trava. Depois de cada ação, a Server Action relê a lista e o
 * pedido, e a página volta relida na mesma resposta. Na recusa que diz que o pedido mudou (`pedidoMudou`: trava nova,
 * outra pessoa já atendeu, login ainda aberto), a ação também relê e a janela fecha: o erro fica no cartão, ao lado do
 * estado de agora (o cartão continua na tela com o erro mesmo se a releitura tirar todos os botões).
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

type Janela = 'liberar' | 'excluir' | 'responder' | null

export interface PropsAcoesDoPedidoLgpd {
  readonly protocolo: string
  /** Do núcleo: `excluir` só na exclusão pendente sem trava (conta, acesso pendente, cupons na fila, brindes). */
  readonly acoes: SaidaLgpdVer['acoes']
  readonly brindesACancelar: SaidaLgpdVer['brindes_a_cancelar']
  readonly brindesEntregues: number
  readonly motivos: readonly MotivoDaRespostaNaTela[]
}

export interface PropsConfirmacaoDaExclusao {
  readonly protocolo: string
  readonly brindesACancelar: SaidaLgpdVer['brindes_a_cancelar']
  readonly brindesEntregues: number
  readonly enviando: boolean
  readonly falha: FalhaDaAcao | null
  readonly aoConfirmar: () => void
}

/** O conteúdo da janela "Excluir os dados": o efeito e a confirmação pelo protocolo digitado. */
export function ConfirmacaoDaExclusao({
  protocolo,
  brindesACancelar,
  brindesEntregues,
  enviando,
  falha,
  aoConfirmar,
}: PropsConfirmacaoDaExclusao) {
  const [digitado, setDigitado] = useState('')
  const confere = confirmaProtocolo(digitado, protocolo)
  return (
    <form
      className={px('pilha')}
      style={g('12px')}
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault()
        if (confere) aoConfirmar()
      }}
    >
      {brindesACancelar.length === 0 ? null : (
        <div className={px('pilha')} style={g('8px')}>
          <p className={px('peq')}>{r.excluir_cancelados}</p>
          <div className={px('lista')}>
            {brindesACancelar.map((b) => {
              const selo = seloDoResgate(b.status)
              return (
                <div key={b.protocolo} className={px('item')}>
                  <b className={px('mono')}>{b.protocolo}</b>
                  <span className={px('status', selo.classe)}>{selo.rotulo}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {brindesEntregues === 0 ? null : (
        <p className={px('peq')}>
          {brindesEntregues === 1 ? r.excluir_entregue : preencher(r.excluir_entregues, { n: brindesEntregues })}
        </p>
      )}
      <Aviso tipo="alerta">{r.excluir_efeito}</Aviso>
      <div className={px('campo')}>
        <label htmlFor="lgpd-confirmar">{r.excluir_digite}</label>
        <input
          className={px('entrada mono')}
          id="lgpd-confirmar"
          name="confirmar"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={protocolo}
          value={digitado}
          onChange={(e) => {
            setDigitado(e.currentTarget.value)
          }}
        />
      </div>
      {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <button className={px('botao botao--bloco')} type="submit" disabled={enviando || !confere}>
        {r.excluir}
      </button>
    </form>
  )
}

export interface PropsFormDaResposta {
  readonly motivos: readonly MotivoDaRespostaNaTela[]
  readonly enviando: boolean
  readonly falha: FalhaDaAcao | null
  readonly aoEnviar: (form: FormData) => void
}

/** O conteúdo da janela "Responder sem atender": os motivos da lista fixa, com o texto que o titular lê. */
export function FormDaResposta({ motivos, enviando, falha, aoEnviar }: PropsFormDaResposta) {
  // Sem motivo escolhido não há o que enviar (o serviço recusaria com "Confira os campos destacados").
  const [escolhido, setEscolhido] = useState(false)
  const erroMotivo = erroDoCampo(falha, 'motivo')
  return (
    <form
      className={px('pilha')}
      style={g('12px')}
      noValidate
      onSubmit={(evento: SubmitEvent<HTMLFormElement>) => {
        evento.preventDefault()
        aoEnviar(new FormData(evento.currentTarget))
      }}
    >
      <p className={px('peq')}>{r.responder_texto}</p>
      <fieldset className={px('opcoes')} style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className={px('sr')}>{r.motivo}</legend>
        {motivos.map((m) => (
          <label key={m.codigo} className={px('opcao')}>
            <input
              type="radio"
              name="motivo"
              value={m.codigo}
              required
              onChange={() => {
                setEscolhido(true)
              }}
            />
            <span>
              {r.motivos[m.codigo]}
              <small>{m.texto}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
      {falha === null || erroMotivo !== null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <button className={px('botao botao--bloco')} type="submit" disabled={enviando || !escolhido}>
        {r.responder_enviar}
      </button>
    </form>
  )
}

export function AcoesDoPedidoLgpd({
  protocolo,
  acoes,
  brindesACancelar,
  brindesEntregues,
  motivos,
}: PropsAcoesDoPedidoLgpd) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  // Estável entre os renders: a `Folha` refaz o ouvinte do `close` quando o `aoFechar` muda.
  const fechar = useCallback(() => {
    setJanela(null)
  }, [])

  function abrir(qual: Exclude<Janela, null>) {
    setFalha(null)
    setJanela(qual)
  }

  async function liberar() {
    setEnviando(true)
    setFalha(null)
    const res = await executar(() => liberarLgpd(protocolo))
    setEnviando(false)
    if (!res.ok) {
      setFalha(res)
      if (pedidoMudou(res.erro)) setJanela(null)
      return
    }
    setJanela(null)
    avisar(textoDaLiberacao(res.dados))
  }

  async function excluirOuConcluir() {
    setEnviando(true)
    setFalha(null)
    const res = await executar(() => excluirLgpd(protocolo))
    setEnviando(false)
    if (!res.ok) {
      setFalha(res)
      // Trava nova (a página volta relida com ela) ou os dados já saíram e só o login falhou (volta com "Encerrar o
      // acesso"): a janela fecha e o erro fica no cartão.
      if (pedidoMudou(res.erro)) setJanela(null)
      return
    }
    setJanela(null)
    avisar(textoDoResultadoDaExclusao(res.dados))
  }

  async function responder(form: FormData) {
    setEnviando(true)
    setFalha(null)
    const res = await executar(() => responderLgpd(protocolo, form))
    setEnviando(false)
    if (!res.ok) {
      setFalha(res)
      if (pedidoMudou(res.erro)) setJanela(null)
      return
    }
    setJanela(null)
    avisar(r.ok_respondido)
  }

  if (!mostraAtendimento(acoes, falha !== null)) return null

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>{r.atendimento}</h2>
      {acoes.concluir_exclusao ? <Aviso tipo="alerta">{r.concluir_aviso}</Aviso> : null}
      {falha === null || janela !== null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <div className={px('linha')} style={g('8px')}>
        {acoes.liberar ? (
          <button
            className={px('botao')}
            type="button"
            disabled={enviando}
            onClick={() => {
              abrir('liberar')
            }}
          >
            {r.liberar}
          </button>
        ) : null}
        {acoes.concluir_exclusao ? (
          <button className={px('botao')} type="button" disabled={enviando} onClick={() => void excluirOuConcluir()}>
            {r.concluir}
          </button>
        ) : null}
        {acoes.excluir ? (
          <button
            className={px('botao')}
            type="button"
            disabled={enviando}
            onClick={() => {
              abrir('excluir')
            }}
          >
            {r.excluir}
          </button>
        ) : null}
        {acoes.responder ? (
          <button
            className={px('botao botao--contorno')}
            type="button"
            disabled={enviando}
            onClick={() => {
              abrir('responder')
            }}
          >
            {r.responder}
          </button>
        ) : null}
      </div>

      {acoes.liberar ? (
        <Folha aberta={janela === 'liberar'} titulo={r.liberar} aoFechar={fechar}>
          <div className={px('pilha')} style={g('12px')}>
            <p className={px('peq')}>{r.liberar_texto}</p>
            {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
            <button
              className={px('botao botao--bloco')}
              type="button"
              disabled={enviando}
              onClick={() => void liberar()}
            >
              {r.liberar}
            </button>
          </div>
        </Folha>
      ) : null}

      {acoes.excluir ? (
        <Folha aberta={janela === 'excluir'} titulo={r.excluir} aoFechar={fechar}>
          <ConfirmacaoDaExclusao
            protocolo={protocolo}
            brindesACancelar={brindesACancelar}
            brindesEntregues={brindesEntregues}
            enviando={enviando}
            falha={falha}
            aoConfirmar={() => void excluirOuConcluir()}
          />
        </Folha>
      ) : null}

      {acoes.responder ? (
        <Folha aberta={janela === 'responder'} titulo={r.responder} aoFechar={fechar}>
          <FormDaResposta
            motivos={motivos}
            enviando={enviando}
            falha={falha}
            aoEnviar={(form) => void responder(form)}
          />
        </Folha>
      ) : null}
    </section>
  )
}
