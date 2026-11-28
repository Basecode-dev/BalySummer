'use client'

import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { MOTIVOS_DA_DEVOLUCAO, TEXTOS_DA_DEVOLUCAO } from '@baly/core/moderacao/esquemas'
import { devolverRecusado } from '@/lib/acoes/moderacao'
import { rotulosDaPlanilha } from '@/lib/mensagens'

/**
 * S-14 (25/11, pedido da Baly): só a gestão devolve para correção um cupom **já recusado**, pelo protocolo, com o motivo
 * da lista (o participante vê o texto) e uma justificativa de 10 a 200 caracteres (fica no banco, fora da auditoria).
 * O aprovado não volta (seria estorno); o em análise volta pelo "Devolver para correção" do cupom aberto.
 *
 * S-24: o mesmo quadro no cupom recusado da planilha de participantes, com o protocolo daquele cupom (campo oculto, a
 * mesma ação `devolverRecusado`); depois de devolver, a tela relê o cupom (`aoDevolver`).
 */

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface PropsDevolverRecusado {
  /** S-24: o cupom da planilha (o protocolo vai num campo oculto, em vez de digitado). */
  readonly protocolo?: string
  readonly aoDevolver?: () => void
}

export function DevolverRecusado({ protocolo, aoDevolver }: PropsDevolverRecusado = {}) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => devolverRecusado(new FormData(formulario)))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    formulario.reset()
    avisar(`${r.dados.protocolo} devolvido para correção. O participante foi avisado.`)
    aoDevolver?.()
  }

  const erroProtocolo = erroDoCampo(falha, 'protocolo')
  const erroJustificativa = erroDoCampo(falha, 'justificativa')
  const erroMotivo = erroDoCampo(falha, 'motivo') === null ? null : 'Escolha o motivo da devolução.'

  return (
    <section className={px('cartao pilha')} style={g('14px')}>
      <h2>{protocolo === undefined ? 'Devolver cupom recusado' : rotulosDaPlanilha.devolver_titulo}</h2>
      <p className={px('peq suave')}>
        Só a gestão. O cupom recusado volta para o participante corrigir os itens e, se quiser, a foto, até o fim do
        cadastro. Cupom aprovado não volta. Cada cupom só pode ser devolvido uma vez.
      </p>
      {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviar(e)} noValidate>
        {protocolo === undefined ? null : <input type="hidden" name="protocolo" value={protocolo} />}
        <div className={px('grade')} style={protocolo === undefined ? undefined : ({ '--c': 1 } as CSSProperties)}>
          {protocolo !== undefined ? null : (
            <div className={px('campo', erroProtocolo !== null && 'campo--erro')}>
              <label htmlFor="devolver-protocolo">Protocolo</label>
              <input
                className={px('entrada')}
                id="devolver-protocolo"
                name="protocolo"
                type="text"
                placeholder="C-1042"
                autoComplete="off"
                autoCapitalize="characters"
                required
                aria-invalid={erroProtocolo === null ? undefined : true}
              />
              {erroProtocolo === null ? null : <p className={px('campo__erro')}>{erroProtocolo}</p>}
            </div>
          )}
          <div className={px('campo', erroMotivo !== null && 'campo--erro')}>
            <label htmlFor="devolver-motivo">Motivo (o participante vê)</label>
            <select
              className={px('entrada')}
              id="devolver-motivo"
              name="motivo"
              required
              defaultValue=""
              aria-invalid={erroMotivo === null ? undefined : true}
            >
              <option value="" disabled>
                Escolha o motivo
              </option>
              {MOTIVOS_DA_DEVOLUCAO.map((m) => (
                <option key={m} value={m}>
                  {TEXTOS_DA_DEVOLUCAO[m]}
                </option>
              ))}
            </select>
            {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
          </div>
        </div>
        <div className={px('campo', erroJustificativa !== null && 'campo--erro')}>
          <label htmlFor="devolver-justificativa">Justificativa</label>
          <input
            className={px('entrada')}
            id="devolver-justificativa"
            name="justificativa"
            type="text"
            placeholder="De 10 a 200 caracteres"
            minLength={10}
            maxLength={200}
            required
            aria-invalid={erroJustificativa === null ? undefined : true}
            aria-describedby="devolver-justificativa-dica"
          />
          <small id="devolver-justificativa-dica">Não escreva dados pessoais na justificativa.</small>
          {erroJustificativa === null ? null : <p className={px('campo__erro')}>{erroJustificativa}</p>}
        </div>
        <div>
          <button className={px('botao botao--contorno')} type="submit" disabled={enviando}>
            {enviando ? 'Devolvendo…' : 'Devolver ao participante'}
          </button>
        </div>
      </form>
    </section>
  )
}
