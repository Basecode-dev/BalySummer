'use client'

import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Icone } from '@/components/app/Icone'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { avancar, cancelar, conferir } from '@/lib/acoes/logistica'
import { cancelavel, proximoPasso } from '@/lib/equipe/logistica'
import { rotulosDaLogistica } from '@/lib/mensagens'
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
 * resta cancelar.
 *
 * **Sem `router.refresh()`:** cada render do detalhe chama `logistica ver`, que grava `endereco_visto` e conta no teto
 * de 120 leituras por hora. A Server Action (que revalida a lista) já volta com a página relida na mesma resposta, e é
 * dela que vêm o status novo, o rastreio e o andamento: um passo = um render do detalhe (o lint barra o `refresh()`).
 */
export interface PropsAcoesDoResgate {
  readonly id: number
  readonly protocolo: string
  readonly status: StatusDoResgate
  /** S-09: brinde da faixa (sem débito: cancelar não devolve pontos) ou resgate antigo (devolve). */
  readonly origem: 'faixa' | 'pedido'
  readonly temRastreio: boolean
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const FEITO: Readonly<Partial<Record<StatusDoResgate, string>>> = {
  aprovado: 'conferida',
  separado: 'separada',
  enviado: 'enviada',
  entregue: 'entregue',
}

export function AcoesDoResgate({ id, protocolo, status, origem, temRastreio }: PropsAcoesDoResgate) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [cancelando, setCancelando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const passo = proximoPasso(status)
  const soCancelar = falha?.erro === 'conta_sinalizada' || falha?.erro === 'conta_restrita'

  async function fazerConferencia() {
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => conferir(id))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar(`${protocolo} conferida.`)
  }

  async function avancarCom(form: FormData) {
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => avancar(id, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar(`${protocolo} ${FEITO[r.dados.status] ?? rotulosDaLogistica.estados[r.dados.status]}.`)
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

  const erroMotivo = erroDoCampo(falha, 'motivo')
  const erroRastreio = erroDoCampo(falha, 'rastreio')
  const botaoCancelar = cancelavel(status) ? (
    <button
      className={px('botao botao--contorno')}
      type="button"
      onClick={() => {
        setFalha(null)
        setCancelando(true)
      }}
    >
      Cancelar entrega
    </button>
  ) : null

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>Ações</h2>
      {falha === null || cancelando || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      {passo === 'enviado' && !soCancelar && !temRastreio ? (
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
          <div className={px('linha')} style={g('8px')}>
            <button className={px('botao')} type="submit" disabled={enviando}>
              Marcar como enviada
            </button>
            {botaoCancelar}
          </div>
        </form>
      ) : passo === null && !cancelavel(status) ? null : (
        <div className={px('linha')} style={g('8px')}>
          {passo === 'conferir' && !soCancelar ? (
            <button className={px('botao')} type="button" disabled={enviando} onClick={() => void fazerConferencia()}>
              <Icone nome="check" />
              Conferir e aprovar
            </button>
          ) : null}
          {passo === 'separado' && !soCancelar ? (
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
          {botaoCancelar}
        </div>
      )}
      {passo === 'conferir' ? <p className={px('peq')}>{rotulosDaLogistica.conferir_dica}</p> : null}
      <p className={px('mini suave')}>
        Desbloqueada → Endereço confirmado → Separada → Enviada (com rastreio) → Entregue. Em falta de estoque, a
        recompensa pode ser substituída por produtos Baly ou outra recompensa de valor equivalente, com aviso prévio ao
        participante (item 9.5).
      </p>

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
    </section>
  )
}
