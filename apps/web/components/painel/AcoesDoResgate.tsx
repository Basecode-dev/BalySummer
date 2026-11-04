'use client'

import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { avancar, cancelar, conferir } from '@/lib/acoes/logistica'
import { cancelavel, proximoPasso } from '@/lib/equipe/logistica'
import { preencher, rotulosDaLogistica, textosDaModeracao } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import { Folha } from './Folha'
import estilos from './painel.module.css'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * Passos da logística no detalhe do resgate (L3 a L5): "Conferir" só em `solicitado` (depois de ver os cupons), o
 * próximo status (Enviado pede o rastreio) e "Cancelar" com motivo de 10 a 200 e confirmação (também com o brinde
 * aguardando o endereço; brinde da faixa cancelado não devolve pontos, porque não houve débito). Conta sinalizada ou
 * bloqueada: o servidor recusa os passos e só resta cancelar (a tela destaca o "Cancelar").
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

type Folhas = 'enviar' | 'cancelar' | null

export function AcoesDoResgate({ id, protocolo, status, origem, temRastreio }: PropsAcoesDoResgate) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [folha, setFolha] = useState<Folhas>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [motivo, setMotivo] = useState('')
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
    avisar(preencher(rotulosDaLogistica.ok_avancou, { protocolo, status: rotulosDaLogistica.estados.aprovado }))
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
    setFolha(null)
    avisar(preencher(rotulosDaLogistica.ok_avancou, { protocolo, status: rotulosDaLogistica.estados[r.dados.status] }))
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
    setFolha(null)
    avisar(preencher(rotulosDaLogistica.ok_cancelado, { protocolo }))
  }

  const erroMotivo = erroDoCampo(falha, 'motivo')
  const rotuloCancelar = origem === 'faixa' ? rotulosDaLogistica.cancelar_brinde : rotulosDaLogistica.cancelar
  // Entregue ou cancelado: não há passo nenhum.
  if (passo === null && !cancelavel(status)) return null

  return (
    <section className={estilos.cartao} aria-labelledby="titulo-passos">
      <h2 id="titulo-passos">{rotulosDaLogistica.passos}</h2>
      {falha === null || folha !== null ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
      <div className={estilos.linha}>
        {passo === 'conferir' && !soCancelar ? (
          <Botao carregando={enviando} onClick={() => void fazerConferencia()}>
            {rotulosDaLogistica.conferir_aprovar}
          </Botao>
        ) : null}
        {(passo === 'separado' || passo === 'entregue') && !soCancelar ? (
          <Botao
            carregando={enviando}
            onClick={() => {
              void avancarCom(new FormData())
            }}
          >
            {rotulosDaLogistica.marcar_como} {rotulosDaLogistica.estados[passo]}
          </Botao>
        ) : null}
        {passo === 'enviado' && !soCancelar ? (
          temRastreio ? (
            <Botao carregando={enviando} onClick={() => void avancarCom(new FormData())}>
              {rotulosDaLogistica.marcar_como} {rotulosDaLogistica.estados.enviado}
            </Botao>
          ) : (
            <Botao
              onClick={() => {
                setFalha(null)
                setFolha('enviar')
              }}
            >
              {rotulosDaLogistica.marcar_como} {rotulosDaLogistica.estados.enviado}
            </Botao>
          )
        ) : null}
        {cancelavel(status) ? (
          <Botao
            variante={soCancelar ? 'destaque' : 'texto'}
            onClick={() => {
              setFalha(null)
              setMotivo('')
              setFolha('cancelar')
            }}
          >
            {rotuloCancelar}
          </Botao>
        ) : null}
      </div>
      {passo === 'conferir' ? <p className={estilos.peq}>{rotulosDaLogistica.conferir_dica}</p> : null}

      <Folha
        aberta={folha === 'enviar'}
        titulo={`${rotulosDaLogistica.marcar_como} ${rotulosDaLogistica.estados.enviado}`}
        aoFechar={() => {
          setFolha(null)
        }}
      >
        <form
          className={estilos.pilha}
          onSubmit={(e) => {
            e.preventDefault()
            void avancarCom(new FormData(e.currentTarget))
          }}
          noValidate
        >
          {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
          <Campo
            rotulo={rotulosDaLogistica.rastreio}
            nome="rastreio"
            autoComplete="off"
            minLength={3}
            maxLength={60}
            required
            erro={erroDoCampo(falha, 'rastreio')}
          />
          <Botao type="submit" carregando={enviando}>
            {rotulosDaLogistica.confirmar_envio}
          </Botao>
        </form>
      </Folha>

      <Folha
        aberta={folha === 'cancelar'}
        titulo={`${rotuloCancelar} ${protocolo}`}
        aoFechar={() => {
          setFolha(null)
        }}
      >
        <form className={estilos.pilha} onSubmit={(e) => void confirmarCancelamento(e)} noValidate>
          <p>{rotulosDaLogistica.cancelar_aviso}</p>
          <p className={estilos.peq}>
            {origem === 'faixa' ? rotulosDaLogistica.cancelar_aviso_faixa : rotulosDaLogistica.cancelar_aviso_pedido}
          </p>
          {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
          <div className={estilos.campo}>
            <label htmlFor="campo-motivo-cancelamento">{rotulosDaLogistica.motivo}</label>
            <p id="campo-motivo-cancelamento-dica" className={estilos.mini}>
              {textosDaModeracao.aviso_motivo}
            </p>
            <textarea
              id="campo-motivo-cancelamento"
              name="motivo"
              className={estilos.entrada}
              minLength={10}
              maxLength={200}
              required
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value)
              }}
              aria-invalid={erroMotivo === null ? undefined : true}
              aria-describedby={
                erroMotivo === null
                  ? 'campo-motivo-cancelamento-dica'
                  : 'campo-motivo-cancelamento-dica campo-motivo-cancelamento-erro'
              }
            />
            <span className={estilos.contagem}>{motivo.trim().length}/200</span>
            {erroMotivo === null ? null : (
              <p id="campo-motivo-cancelamento-erro" className={estilos.erroDoCampo}>
                {erroMotivo}
              </p>
            )}
          </div>
          <Botao type="submit" variante="destaque" carregando={enviando}>
            {origem === 'faixa'
              ? rotulosDaLogistica.confirmar_cancelamento_brinde
              : rotulosDaLogistica.confirmar_cancelamento}
          </Botao>
        </form>
      </Folha>
    </section>
  )
}
