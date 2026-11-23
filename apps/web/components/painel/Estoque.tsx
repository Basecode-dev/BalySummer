'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaEstoqueListar } from '@baly/core/resgate/esquemas'
import { MOTIVOS_DO_AJUSTE, REPOSICAO_MAXIMA } from '@baly/core/resgate/esquemas'
import { ajustarEstoque, reporEstoque } from '@/lib/acoes/gestao'
import { imagemDaFaixa } from '@/lib/cartela/recompensas'
import { numero } from '@/lib/equipe/datas'
import { rotulosDoEstoque } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * A tabela do `admin-estoque.html` do colega (T1, T2, G8): controle interno da equipe. "Repor" (logística e gestão)
 * gera um `idem` ao abrir a janela e o repete no "tentar de novo" (P-130); "Ajustar total" (auditor e gestão) leva o
 * motivo da lista fechada (nada de texto livre na auditoria). Os botões seguem o papel do `equipe.eu`; quem barra é o
 * serviço.
 */
type Item = SaidaEstoqueListar[number]
type Janela = { readonly tipo: 'repor' | 'ajustar'; readonly item: Item; readonly idem: string } | null

const NIVEL = {
  disponivel: ['Normal', 'status--ok'],
  ultimas_unidades: ['Estoque baixo', 'status--alerta'],
  esgotado: ['Esgotado', 'status--erro'],
} as const

/** "64%", "6.4%": uma casa, como no mockup. */
export function porcento(pct: number): string {
  const limitado = Math.max(0, Math.min(100, pct))
  return `${String(Number(limitado.toFixed(1)))}%`
}

export interface PropsEstoque {
  readonly itens: SaidaEstoqueListar
  readonly podeRepor: boolean
  readonly podeAjustar: boolean
}

export function Estoque({ itens, podeRepor, podeAjustar }: PropsEstoque) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  function abrir(tipo: 'repor' | 'ajustar', item: Item) {
    setFalha(null)
    setJanela({ tipo, item, idem: crypto.randomUUID() })
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (janela === null) return
    const form = new FormData(evento.currentTarget)
    form.set('idem', janela.idem)
    setEnviando(true)
    setFalha(null)
    const premio = janela.item.premio_id
    const r =
      janela.tipo === 'repor'
        ? await executar(() => reporEstoque(premio, form))
        : await executar(() => ajustarEstoque(premio, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      if (r.erro === 'idem_reutilizado') router.refresh()
      return
    }
    avisar(janela.tipo === 'repor' ? 'Estoque reposto.' : 'Estoque ajustado. A gestão recebeu um alerta.')
    setJanela(null)
    router.refresh()
  }

  return (
    <>
      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <thead>
              <tr>
                <th>Item</th>
                <th className={px('dir')}>Total</th>
                <th className={px('dir')}>Reservado</th>
                <th className={px('dir')}>Entregue</th>
                <th className={px('dir')}>Disponível</th>
                <th>Restante</th>
                <th>Nível</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {itens.length === 0 ? (
                <tr>
                  <td colSpan={8} className={px('suave')}>
                    {rotulosDoEstoque.vazio}
                  </td>
                </tr>
              ) : (
                itens.map((item) => {
                  const imagem = imagemDaFaixa(item.faixa_pontos, item.imagem_url)
                  const pct = Math.max(0, Math.min(100, item.pct_restante))
                  const [nivel, classe] = NIVEL[item.estado]
                  return (
                    <tr key={item.premio_id}>
                      <td>
                        <div className={px('linha')} style={{ '--g': '10px', flexWrap: 'nowrap' } as CSSProperties}>
                          {imagem === null ? null : (
                            <img
                              src={imagem}
                              alt=""
                              width={40}
                              height={40}
                              referrerPolicy="no-referrer"
                              style={{ width: 40, height: 40, objectFit: 'contain' }}
                            />
                          )}
                          <span>
                            <b>{item.nome}</b>
                            <br />
                            <span className={px('mini suave')}>
                              Faixa de {item.faixa_pontos}
                              {item.ativo ? '' : ' · inativa'}
                            </span>
                          </span>
                        </div>
                      </td>
                      {item.por_modelo ? (
                        <td colSpan={7} className={px('peq suave')}>
                          Estoque por modelo de ioiô (abaixo): {numero(item.reservado)} concedidos ·{' '}
                          {numero(item.entregue)} entregues
                        </td>
                      ) : (
                        <>
                          <td className={px('dir')}>{numero(item.estoque_total)}</td>
                          <td className={px('dir')}>{numero(item.reservado)}</td>
                          <td className={px('dir')}>{numero(item.entregue)}</td>
                          <td className={px('dir')}>
                            <b>{numero(item.disponivel)}</b>
                          </td>
                          <td style={{ minWidth: '130px' }}>
                            <div
                              className={px('barra')}
                              role="progressbar"
                              aria-valuenow={Math.round(pct)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            >
                              <span style={{ width: `${String(pct)}%` }} />
                            </div>
                            <span className={px('mini num')}>{porcento(item.pct_restante)}</span>
                          </td>
                          <td>
                            <span className={px('status', classe)}>{nivel}</span>
                          </td>
                          <td className={px('dir')}>
                            <div
                              className={px('linha')}
                              style={{ '--g': '6px', flexWrap: 'nowrap', justifyContent: 'flex-end' } as CSSProperties}
                            >
                              {podeRepor ? (
                                <button
                                  className={px('botao botao--peq')}
                                  type="button"
                                  onClick={() => {
                                    abrir('repor', item)
                                  }}
                                >
                                  Repor
                                </button>
                              ) : null}
                              {podeAjustar ? (
                                <button
                                  className={px('botao botao--contorno botao--peq')}
                                  type="button"
                                  onClick={() => {
                                    abrir('ajustar', item)
                                  }}
                                >
                                  Ajustar total
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Folha
        aberta={janela !== null}
        titulo={janela?.tipo === 'ajustar' ? 'Ajustar estoque total' : 'Repor estoque'}
        aoFechar={() => {
          setJanela(null)
        }}
      >
        {janela === null ? null : (
          <>
            <p>
              Item: <b>{janela.item.nome}</b>
            </p>
            <form
              className={px('pilha')}
              style={{ '--g': '14px' } as CSSProperties}
              onSubmit={(e) => void enviar(e)}
              noValidate
            >
              {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              {janela.tipo === 'repor' ? (
                <Campo
                  id="qtd"
                  rotulo="Quantidade a adicionar"
                  name="quantidade"
                  type="number"
                  placeholder="200"
                  min={1}
                  max={REPOSICAO_MAXIMA}
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  erro={erroDoCampo(falha, 'quantidade')}
                />
              ) : (
                <>
                  <Campo
                    id="total"
                    rotulo="Novo total"
                    name="estoque_total"
                    type="number"
                    placeholder="1500"
                    min={0}
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    defaultValue={janela.item.estoque_total}
                    dica="Não pode ficar abaixo do que já foi reservado e entregue."
                    erro={erroDoCampo(falha, 'estoque_total')}
                  />
                  <div className={px('campo')}>
                    <label htmlFor="motivo-ajuste">{rotulosDoEstoque.motivo}</label>
                    <select id="motivo-ajuste" name="motivo" className={px('entrada')} defaultValue="">
                      <option value="">{rotulosDoEstoque.sem_motivo}</option>
                      {MOTIVOS_DO_AJUSTE.map((m) => (
                        <option key={m} value={m}>
                          {rotulosDoEstoque.motivos[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
                {janela.tipo === 'repor' ? 'Repor' : 'Salvar'}
              </button>
            </form>
          </>
        )}
      </Folha>
    </>
  )
}
