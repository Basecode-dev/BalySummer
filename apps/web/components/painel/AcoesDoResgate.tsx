'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Icone } from '@/components/app/Icone'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { avancar, cancelar, corrigirRastreio, naoEntregue, reenviar } from '@/lib/acoes/logistica'
import { cancelavel, mensagemDoDesfecho, proximoPasso, temDesfecho } from '@/lib/equipe/logistica'
import { preencher, rotulosDaLogistica } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * As "Ações" do `admin-resgate.html` do colega (L3 a L5): o próximo passo da logística ("Conferir e aprovar" em
 * `solicitado`, depois de ver os cupons; "Marcar como separada"; o código de rastreio na própria seção e "Marcar
 * como enviada"; "Marcar como entregue") e "Cancelar entrega", com motivo de 10 a 200 na janela dele (o cancelamento
 * é definitivo; o mockup chamava de "Suspender"). Conta sinalizada ou bloqueada: o servidor recusa os passos e só
 * resta cancelar. S-12 (regulamento vs3): no pedido **enviado**, os dois desfechos, cada um com a sua janela de
 * confirmação: "Não entregue (3 tentativas)" encerra sem reenvio (9.11) e "Extravio, avaria ou falha na entrega:
 * reenviar" volta para a separação (9.9); o banco confere de novo o estado, o papel e (no reenvio) o conflito de
 * interesse, e registra os dois na auditoria com alerta. A recusa aparece na janela (`role="alert"`); depois de um
 * desfecho que deu certo, a janela fecha e os botões dele somem: o foco vai para o aviso do resultado, no topo das
 * Ações (sem o toast, para o leitor de tela não ler duas vezes).
 *
 * **Sem `router.refresh()`:** cada render do detalhe chama `logistica ver`, que grava `endereco_visto` e conta no teto
 * de 120 leituras por hora. A Server Action (que revalida a lista) já volta com a página relida na mesma resposta, e é
 * dela que vêm o status novo, o rastreio e o andamento: um passo = um render do detalhe (o lint barra o `refresh()`).
 *
 * S-16 (P-340): "Marcar como enviada" pede o código **e o link** da página de rastreio (qualquer transportadora,
 * `https://`); com o brinde enviado, "Corrigir rastreio" troca os dois, e o participante é avisado de novo (sino e
 * e-mail). Também completa o link dos enviados antes da S-16.
 */
export interface PropsAcoesDoResgate {
  readonly id: number
  readonly protocolo: string
  readonly status: StatusDoResgate
  /** S-09: brinde da faixa (sem débito: cancelar não devolve pontos) ou resgate antigo (devolve). */
  readonly origem: 'faixa' | 'pedido'
  readonly temRastreio: boolean
  /** S-16: o código e o link gravados (para "Corrigir rastreio" começar com eles). */
  readonly rastreio?: string | null
  readonly rastreioUrl?: string | null
  /** S-13: faixa com estoque por modelo (os ioiôs): a separação pede o modelo. */
  readonly porModelo?: boolean
  /** S-13: os modelos com unidade em estoque, para a separação de um ioiô. */
  readonly modelos?: readonly { readonly id: number; readonly nome: string; readonly disponivel: number }[]
  /**
   * S-22: o brinde está num envio com outros; o próximo passo (separar, enviar, entregue) é do quadro "Neste envio".
   * Cancelar, os desfechos e corrigir o rastreio continuam aqui.
   */
  readonly noEnvio?: boolean
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const FEITO: Readonly<Partial<Record<StatusDoResgate, string>>> = {
  aprovado: 'conferida',
  separado: 'separada',
  enviado: 'enviada',
  entregue: 'entregue',
}

export type Desfecho = 'nao_entregue' | 'reenviar'

const DESFECHOS: Readonly<
  Record<Desfecho, { readonly titulo: string; readonly texto: string; readonly confirmar: string; readonly ok: string }>
> = {
  nao_entregue: {
    titulo: rotulosDaLogistica.nao_entregue,
    texto: rotulosDaLogistica.nao_entregue_texto,
    confirmar: rotulosDaLogistica.nao_entregue_confirmar,
    ok: rotulosDaLogistica.ok_nao_entregue,
  },
  reenviar: {
    titulo: rotulosDaLogistica.reenviar,
    texto: rotulosDaLogistica.reenviar_texto,
    confirmar: rotulosDaLogistica.reenviar_confirmar,
    ok: rotulosDaLogistica.ok_reenviar,
  },
}

/** O conteúdo da janela de um desfecho: o que acontece, o registro na auditoria e o botão que confirma. */
export function ConfirmacaoDoDesfecho({
  tipo,
  enviando,
  falha,
  aoConfirmar,
}: {
  readonly tipo: Desfecho
  readonly enviando: boolean
  readonly falha: FalhaDaAcao | null
  readonly aoConfirmar: () => void
}) {
  const d = DESFECHOS[tipo]
  return (
    <div className={px('pilha')} style={g('14px')}>
      <p className={px('peq')}>{d.texto}</p>
      <p className={px('mini suave')}>{rotulosDaLogistica.desfecho_auditoria}</p>
      {falha === null ? null : (
        <Aviso tipo="erro" role="alert">
          {mensagemDoDesfecho(falha)}
        </Aviso>
      )}
      <button className={px('botao botao--bloco')} type="button" disabled={enviando} onClick={aoConfirmar}>
        {d.confirmar}
      </button>
    </div>
  )
}

export function AcoesDoResgate({
  id,
  protocolo,
  status,
  origem,
  temRastreio,
  rastreio = null,
  rastreioUrl = null,
  porModelo = false,
  modelos = [],
  noEnvio = false,
}: PropsAcoesDoResgate) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [cancelando, setCancelando] = useState(false)
  const [corrigindo, setCorrigindo] = useState(false)
  const [desfecho, setDesfecho] = useState<Desfecho | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  /** O resultado do último desfecho, mostrado no topo; o foco vai para ele quando a janela fecha. */
  const [feito, setFeito] = useState<string | null>(null)
  const feitoRef = useRef<HTMLDivElement>(null)
  const focarFeito = useRef(false)
  const passo = noEnvio ? null : proximoPasso(status)
  const soCancelar = falha?.erro === 'conta_sinalizada' || falha?.erro === 'conta_restrita'

  async function avancarCom(form: FormData) {
    setEnviando(true)
    setFalha(null)
    setFeito(null)
    const r = await executar(() => avancar(id, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar(`${protocolo} ${FEITO[r.dados.status] ?? rotulosDaLogistica.estados[r.dados.status]}.`)
  }

  async function confirmarCorrecao(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => corrigirRastreio(id, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setCorrigindo(false)
    avisar(
      r.dados.alterado
        ? `${protocolo}: rastreio corrigido. O participante foi avisado.`
        : `${protocolo}: o código e o link já eram estes; nada mudou.`,
    )
  }

  async function confirmarCancelamento(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => cancelar(id, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setCancelando(false)
    avisar(`${protocolo} cancelada. O participante foi avisado.`)
  }

  async function confirmarDesfecho(tipo: Desfecho) {
    setEnviando(true)
    setFalha(null)
    const r = tipo === 'nao_entregue' ? await executar(() => naoEntregue(id)) : await executar(() => reenviar(id))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    focarFeito.current = true
    setFeito(preencher(DESFECHOS[tipo].ok, { protocolo }))
    setDesfecho(null)
  }

  const erroMotivo = erroDoCampo(falha, 'motivo')
  const erroRastreio = erroDoCampo(falha, 'rastreio')
  const erroLink = erroDoCampo(falha, 'rastreio_url')
  const campoDoLink = (idDoCampo: string, valor: string | null) => (
    <div className={px('campo', erroLink !== null && 'campo--erro')}>
      <label htmlFor={idDoCampo}>Link de rastreio</label>
      <input
        className={px('entrada')}
        id={idDoCampo}
        name="rastreio_url"
        type="url"
        inputMode="url"
        placeholder="https://rastreamento.correios.com.br/…"
        autoComplete="off"
        maxLength={300}
        required
        defaultValue={valor ?? undefined}
        aria-invalid={erroLink === null ? undefined : true}
      />
      <small>
        A página de rastreio da transportadora, começando com https://. Vai para o participante no site e por e-mail.
      </small>
      {erroLink === null ? null : <p className={px('campo__erro')}>{erroLink}</p>}
    </div>
  )
  const botaoCorrigir =
    status === 'enviado' && !soCancelar ? (
      <button
        className={px('botao botao--contorno')}
        type="button"
        disabled={enviando}
        onClick={() => {
          setFalha(null)
          setFeito(null)
          setCorrigindo(true)
        }}
      >
        {rastreioUrl === null ? 'Completar o link de rastreio' : 'Corrigir rastreio'}
      </button>
    ) : null
  const botaoCancelar = cancelavel(status) ? (
    <button
      className={px('botao botao--contorno')}
      type="button"
      onClick={() => {
        setFalha(null)
        setFeito(null)
        setCancelando(true)
      }}
    >
      Cancelar entrega
    </button>
  ) : null
  const botoesDoDesfecho = temDesfecho(status)
    ? (['nao_entregue', 'reenviar'] as const).map((tipo) => (
        <button
          key={tipo}
          className={px('botao botao--contorno')}
          type="button"
          disabled={enviando}
          onClick={() => {
            setFalha(null)
            setFeito(null)
            setDesfecho(tipo)
          }}
        >
          {DESFECHOS[tipo].titulo}
        </button>
      ))
    : null

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>Ações</h2>
      {feito === null ? null : (
        <div ref={feitoRef} className={px('aviso aviso--ok')} tabIndex={-1}>
          <Icone nome="check" />
          <div>{feito}</div>
        </div>
      )}
      {falha === null || cancelando || corrigindo || desfecho !== null || falha.campos !== undefined ? null : (
        <Aviso tipo="erro">{falha.mensagem}</Aviso>
      )}
      {passo === 'enviado' && !soCancelar && !(temRastreio && rastreioUrl !== null) ? (
        <form
          className={px('pilha')}
          style={g('12px')}
          onSubmit={(e) => {
            e.preventDefault()
            void avancarCom(new FormData(e.currentTarget))
          }}
          noValidate
        >
          <div className={px('campo', erroRastreio !== null && 'campo--erro')}>
            <label htmlFor="rastreio">Código de rastreio</label>
            <input
              className={px('entrada')}
              id="rastreio"
              name="rastreio"
              type="text"
              placeholder="Ex.: BR123456789"
              autoComplete="off"
              minLength={3}
              maxLength={60}
              required
              aria-invalid={erroRastreio === null ? undefined : true}
            />
            <small>Obrigatório para marcar como enviada.</small>
            {erroRastreio === null ? null : <p className={px('campo__erro')}>{erroRastreio}</p>}
          </div>
          {campoDoLink('rastreio-url', rastreioUrl)}
          <div className={px('linha')} style={g('8px')}>
            <button className={px('botao')} type="submit" disabled={enviando}>
              Marcar como enviada
            </button>
            {botaoCancelar}
          </div>
        </form>
      ) : passo === null && !cancelavel(status) && !temDesfecho(status) ? null : (
        <div className={px('linha')} style={g('8px')}>
          {passo === 'separado' && !soCancelar && porModelo ? (
            modelos.length === 0 ? (
              <p className={px('peq')}>
                Nenhum modelo de ioiô com unidade em estoque. Reponha em{' '}
                <Link href="/admin/estoque" prefetch={false}>
                  Estoque
                </Link>{' '}
                para separar.
              </p>
            ) : (
              <form
                className={px('linha')}
                style={g('8px')}
                onSubmit={(e) => {
                  e.preventDefault()
                  void avancarCom(new FormData(e.currentTarget))
                }}
              >
                <label className={px('sr')} htmlFor="modelo-do-ioio">
                  Modelo do ioiô
                </label>
                <select id="modelo-do-ioio" name="modelo_id" className={px('entrada')} required defaultValue="">
                  <option value="" disabled>
                    Escolha o modelo
                  </option>
                  {modelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome} · {m.disponivel} em estoque
                    </option>
                  ))}
                </select>
                <button className={px('botao')} type="submit" disabled={enviando}>
                  <Icone nome="check" />
                  Marcar como separada
                </button>
              </form>
            )
          ) : passo === 'separado' && !soCancelar ? (
            <button
              className={px('botao')}
              type="button"
              disabled={enviando}
              onClick={() => void avancarCom(new FormData())}
            >
              <Icone nome="check" />
              Marcar como separada
            </button>
          ) : null}
          {passo === 'enviado' && !soCancelar ? (
            <button
              className={px('botao')}
              type="button"
              disabled={enviando}
              onClick={() => void avancarCom(new FormData())}
            >
              Marcar como enviada
            </button>
          ) : null}
          {passo === 'entregue' && !soCancelar ? (
            <button
              className={px('botao')}
              type="button"
              disabled={enviando}
              onClick={() => void avancarCom(new FormData())}
            >
              <Icone nome="check" />
              Marcar como entregue
            </button>
          ) : null}
          {botaoCorrigir}
          {botoesDoDesfecho}
          {botaoCancelar}
        </div>
      )}
      {noEnvio ? (
        <p className={px('peq')}>Este brinde vai junto com os outros do envio: use os botões de "Neste envio".</p>
      ) : null}
      <p className={px('mini suave')}>
        Desbloqueada → Em conferência → Separada → Enviada (com rastreio) → Entregue, ou Não entregue depois das 3
        tentativas (item 9.5). Em falta de estoque, a recompensa pode ser substituída por produtos Baly ou outra
        recompensa de valor equivalente, com aviso prévio ao participante (item 9.5).
      </p>

      <Folha
        aberta={corrigindo}
        titulo="Corrigir rastreio"
        aoFechar={() => {
          setCorrigindo(false)
          setFalha(null)
        }}
      >
        <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void confirmarCorrecao(e)} noValidate>
          <p className={px('peq')}>
            O participante recebe outro aviso no site e outro e-mail com o código e o link novos.
          </p>
          {falha === null || falha.campos !== undefined ? null : (
            <Aviso tipo="erro" role="alert">
              {falha.mensagem}
            </Aviso>
          )}
          <div className={px('campo', erroRastreio !== null && 'campo--erro')}>
            <label htmlFor="rastreio-correcao">Código de rastreio</label>
            <input
              className={px('entrada')}
              id="rastreio-correcao"
              name="rastreio"
              type="text"
              autoComplete="off"
              minLength={3}
              maxLength={60}
              required
              defaultValue={rastreio ?? undefined}
              aria-invalid={erroRastreio === null ? undefined : true}
            />
            {erroRastreio === null ? null : <p className={px('campo__erro')}>{erroRastreio}</p>}
          </div>
          {campoDoLink('rastreio-url-correcao', rastreioUrl)}
          <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
            Salvar e avisar o participante
          </button>
        </form>
      </Folha>

      <Folha
        aberta={cancelando}
        titulo="Cancelar entrega"
        aoFechar={() => {
          setCancelando(false)
        }}
      >
        <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void confirmarCancelamento(e)} noValidate>
          <p className={px('peq suave')}>
            {rotulosDaLogistica.cancelar_aviso}{' '}
            {origem === 'faixa' ? rotulosDaLogistica.cancelar_aviso_faixa : rotulosDaLogistica.cancelar_aviso_pedido}
          </p>
          {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
          <div className={px('campo', erroMotivo !== null && 'campo--erro')}>
            <label htmlFor="mot">Motivo interno</label>
            <textarea
              className={px('entrada')}
              id="mot"
              name="motivo"
              placeholder="De 10 a 200 caracteres"
              minLength={10}
              maxLength={200}
              required
              aria-invalid={erroMotivo === null ? undefined : true}
            />
            <small>Fica registrado na auditoria e gera alerta para a gestão.</small>
            {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
          </div>
          <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
            Cancelar entrega
          </button>
        </form>
      </Folha>

      <Folha
        aberta={desfecho !== null}
        titulo={desfecho === null ? '' : DESFECHOS[desfecho].titulo}
        aoFechar={() => {
          // A recusa fica na janela (com o texto do desfecho); fechada, não volta como o texto comum no topo.
          setDesfecho(null)
          setFalha(null)
          // A `Folha` devolve o foco ao botão que a abriu, que some com o status novo: depois dela, o foco vai para o
          // aviso do resultado (nunca para o `body`).
          if (focarFeito.current) {
            focarFeito.current = false
            feitoRef.current?.focus()
          }
        }}
      >
        {desfecho === null ? null : (
          <ConfirmacaoDoDesfecho
            tipo={desfecho}
            enviando={enviando}
            falha={falha}
            aoConfirmar={() => void confirmarDesfecho(desfecho)}
          />
        )}
      </Folha>
    </section>
  )
}
