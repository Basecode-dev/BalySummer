'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Icone } from '@/components/app/Icone'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { avancarEnvio } from '@/lib/acoes/logistica'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { seloDoResgate } from './statusDoResgate'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * S-22 (P-346, 26/11): "Neste envio", no detalhe da entrega, quando a pessoa tem mais de um brinde no mesmo envio (em
 * preparo: aprovados e separados para o mesmo endereço; enviado: o mesmo rastreio). O próximo passo vale para todos:
 * **separar** (o modelo de cada ioiô), **enviar** (um código e um link) e **marcar como entregue**. Os que já estão
 * separados esperam os outros: o envio só sai quando todos estão separados. Como nas Ações, sem `router.refresh()`: a
 * Server Action revalida a lista e a resposta já traz o detalhe relido (uma leitura auditada por passo).
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface BrindeDoEnvio {
  readonly id: number
  readonly protocolo: string
  readonly status: StatusDoResgate
  readonly por_modelo: boolean
  readonly entrega: 'casa' | 'retirada'
  /** "01 ioiô BALY · faixa de 30" */
  readonly rotulo: string
}

export interface ModeloComSaldo {
  readonly id: number
  readonly nome: string
  readonly disponivel: number
}

type Para = 'separado' | 'enviado' | 'entregue'

/** O passo do envio: separar os aprovados; com todos separados, enviar; com todos enviados, entregue. */
export function passoDoEnvio(
  brindes: readonly BrindeDoEnvio[],
): { readonly para: Para; readonly ids: number[] } | null {
  const aprovados = brindes.filter((b) => b.status === 'aprovado')
  if (aprovados.length > 0) return { para: 'separado', ids: aprovados.map((b) => b.id) }
  if (brindes.every((b) => b.status === 'separado')) return { para: 'enviado', ids: brindes.map((b) => b.id) }
  if (brindes.every((b) => b.status === 'enviado')) return { para: 'entregue', ids: brindes.map((b) => b.id) }
  return null
}

const FEITO: Readonly<Record<Para, string>> = { separado: 'separados', enviado: 'enviados', entregue: 'entregues' }

export function AcoesDoEnvio({
  brindes,
  modelos,
}: {
  readonly brindes: readonly BrindeDoEnvio[]
  readonly modelos: readonly ModeloComSaldo[]
}) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const passo = passoDoEnvio(brindes)
  const n = passo === null ? 0 : passo.ids.length
  const ioios = passo?.para === 'separado' ? brindes.filter((b) => passo.ids.includes(b.id) && b.por_modelo) : []
  const emCasa = brindes.every((b) => b.entrega === 'casa')
  const erroRastreio = erroDoCampo(falha, 'rastreio')
  const erroLink = erroDoCampo(falha, 'rastreio_url')

  async function avancar(form: FormData) {
    if (passo === null) return
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => avancarEnvio(passo.ids, passo.para, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar(`${String(r.dados.ids.length)} brindes ${FEITO[r.dados.status]}.`)
  }

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <div className={px('linha entre')}>
        <h2>Neste envio</h2>
        <span className={px('status status--info')}>{brindes.length} brindes</span>
      </div>
      <p className={px('peq suave')}>
        Os brindes desta pessoa que vão juntos, para o mesmo endereço: um pacote e um código de rastreio só.
      </p>
      <div className={px('lista')}>
        {brindes.map((b) => (
          <div key={b.id} className={px('item')}>
            <div>
              <b>{b.rotulo}</b>
              <p className={px('mini suave')}>
                <Link className={px('mono')} href={`/admin/resgates/${String(b.id)}`} prefetch={false}>
                  {b.protocolo}
                </Link>
              </p>
            </div>
            <span className={px('status', seloDoResgate(b.status).classe)}>{seloDoResgate(b.status).rotulo}</span>
          </div>
        ))}
      </div>
      {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      {passo === null ? (
        <p className={px('peq')}>Nenhum passo do envio agora: cada brinde segue pelas próprias ações.</p>
      ) : (
        <form
          className={px('pilha')}
          style={g('12px')}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void avancar(new FormData(e.currentTarget))
          }}
        >
          {passo.para === 'separado' && ioios.length > 0 ? (
            modelos.length === 0 ? (
              <p className={px('peq')}>
                Nenhum modelo de ioiô com unidade em estoque. Reponha em{' '}
                <Link href="/admin/estoque" prefetch={false}>
                  Estoque
                </Link>{' '}
                para separar.
              </p>
            ) : (
              ioios.map((b) => (
                <div key={b.id} className={px('campo')}>
                  <label htmlFor={`modelo-${String(b.id)}`}>Modelo do ioiô · {b.protocolo}</label>
                  <select
                    id={`modelo-${String(b.id)}`}
                    name={`modelo-${String(b.id)}`}
                    className={px('entrada')}
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Escolha o modelo
                    </option>
                    {modelos.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nome} · {m.disponivel} em estoque
                      </option>
                    ))}
                  </select>
                </div>
              ))
            )
          ) : null}
          {passo.para === 'enviado' && emCasa ? (
            <>
              <div className={px('campo', erroRastreio !== null && 'campo--erro')}>
                <label htmlFor="envio-rastreio">Código de rastreio (um só para o envio)</label>
                <input
                  className={px('entrada')}
                  id="envio-rastreio"
                  name="rastreio"
                  type="text"
                  placeholder="Ex.: BR123456789"
                  autoComplete="off"
                  minLength={3}
                  maxLength={60}
                  required
                />
                {erroRastreio === null ? null : <p className={px('campo__erro')}>{erroRastreio}</p>}
              </div>
              <div className={px('campo', erroLink !== null && 'campo--erro')}>
                <label htmlFor="envio-rastreio-url">Link de rastreio</label>
                <input
                  className={px('entrada')}
                  id="envio-rastreio-url"
                  name="rastreio_url"
                  type="url"
                  inputMode="url"
                  placeholder="https://rastreamento.correios.com.br/…"
                  autoComplete="off"
                  maxLength={300}
                  required
                />
                <small>O participante recebe um aviso e um e-mail só, com todos os brindes.</small>
                {erroLink === null ? null : <p className={px('campo__erro')}>{erroLink}</p>}
              </div>
            </>
          ) : null}
          {passo.para === 'separado' && n < brindes.length ? (
            <p className={px('mini suave')}>Os já separados esperam: o envio sai quando todos estiverem separados.</p>
          ) : null}
          <div>
            <button
              className={px('botao')}
              type="submit"
              disabled={enviando || (passo.para === 'separado' && ioios.length > 0 && modelos.length === 0)}
            >
              <Icone nome="check" />
              {passo.para === 'separado'
                ? `Marcar ${n === 1 ? 'o que falta' : `os ${String(n)}`} como ${n === 1 ? 'separado' : 'separados'}`
                : passo.para === 'enviado'
                  ? `Marcar os ${String(n)} como enviados`
                  : `Marcar os ${String(n)} como entregues`}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
