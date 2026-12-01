'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaEstoqueListar, SaidaPecas } from '@baly/core/resgate/esquemas'
import { MOTIVOS_DO_AJUSTE, REPOSICAO_MAXIMA } from '@baly/core/resgate/esquemas'
import { nomePelaRegra } from '@baly/core/resgate/estoquePorItem'
import { ajustarEstoque, ajustarPeca, reporEstoque, reporPeca } from '@/lib/acoes/gestao'
import { imagemDaFaixa } from '@/lib/cartela/recompensas'
import { numero } from '@/lib/equipe/datas'
import { rotulosDoEstoque } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { faixasEmTexto } from './ModelosDeIoio.tsx'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * A tabela do `admin-estoque.html` do colega (T1, T2, G8): controle interno da equipe. "Repor" (logística e gestão)
 * gera um `idem` ao abrir a janela e o repete no "tentar de novo" (P-130); "Ajustar total" (auditor e gestão) leva o
 * motivo da lista fechada (nada de texto livre na auditoria). Os botões seguem o papel do `equipe.eu`; quem barra é o
 * serviço.
 *
 * S-15 (P-338): as peças comuns a várias faixas (o fardo de Baly Limão das faixas de 45, 75 e 200) aparecem no topo,
 * cada uma numa linha própria, com os mesmos números e botões; a faixa que leva a peça diz isso, e os números dela
 * são da outra peça (Energito, Cooler, caixa do kit).
 *
 * S-28 (P-372): a faixa com estoque próprio que fica negativa ganha o mesmo aviso "Faltam N" do fardo, com o nome do
 * item no estoque (o da faixa por modelo, o ioiô, fica na seção dos modelos).
 */
type Item = SaidaEstoqueListar[number]
type Peca = SaidaPecas[number]
type Alvo = { readonly tipo: 'faixa'; readonly item: Item } | { readonly tipo: 'peca'; readonly peca: Peca }
type Janela = { readonly tipo: 'repor' | 'ajustar'; readonly alvo: Alvo; readonly idem: string } | null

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
  /** S-15: vazio enquanto o banco não tem a migração fardo_comum. */
  readonly pecas?: SaidaPecas
  readonly podeRepor: boolean
  readonly podeAjustar: boolean
}

const nomeDoAlvo = (alvo: Alvo) => (alvo.tipo === 'faixa' ? alvo.item.nome : alvo.peca.nome)
const totalDoAlvo = (alvo: Alvo) => (alvo.tipo === 'faixa' ? alvo.item.estoque_total : alvo.peca.estoque_total)

export function Estoque({ itens, pecas = [], podeRepor, podeAjustar }: PropsEstoque) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  function abrir(tipo: 'repor' | 'ajustar', alvo: Alvo) {
    setFalha(null)
    setJanela({ tipo, alvo, idem: crypto.randomUUID() })
  }

  /** A peça comum que cada faixa leva (premio_id → nome da peça). */
  const pecaDaFaixa = new Map(pecas.flatMap((p) => p.faixas.map((f) => [f.premio_id, p.nome] as const)))

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (janela === null) return
    const form = new FormData(evento.currentTarget)
    form.set('idem', janela.idem)
    setEnviando(true)
    setFalha(null)
    const { alvo } = janela
    const r =
      alvo.tipo === 'peca'
        ? janela.tipo === 'repor'
          ? await executar(() => reporPeca(alvo.peca.id, form))
          : await executar(() => ajustarPeca(alvo.peca.id, form))
        : janela.tipo === 'repor'
          ? await executar(() => reporEstoque(alvo.item.premio_id, form))
          : await executar(() => ajustarEstoque(alvo.item.premio_id, form))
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

  const celulas = (n: Numeros, alvo: Alvo) => (
    <CelulasDoEstoque
      numeros={n}
      aoRepor={
        podeRepor
          ? () => {
              abrir('repor', alvo)
            }
          : null
      }
      aoAjustar={
        podeAjustar
          ? () => {
              abrir('ajustar', alvo)
            }
          : null
      }
    />
  )

  return (
    <>
      {pecas
        .filter((p) => p.disponivel < 0)
        .map((p) => (
          <Aviso key={p.id} tipo="alerta">
            Faltam {numero(-p.disponivel)} de {p.nome} para os brindes já concedidos. Reponha no Estoque.
          </Aviso>
        ))}
      {itens
        .filter((i) => !i.por_modelo && i.disponivel < 0)
        .map((i) => (
          <Aviso key={`faixa-${String(i.premio_id)}`} tipo="alerta">
            Faltam {numero(-i.disponivel)} de {i.nome_no_estoque ?? nomePelaRegra(i.nome)} (faixa de{' '}
            {numero(i.faixa_pontos)} pontos) para os brindes já concedidos. Reponha no Estoque.
          </Aviso>
        ))}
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
              {pecas.map((p) => (
                <tr key={`peca-${String(p.id)}`}>
                  <td>
                    <b>{p.nome}</b>
                    <br />
                    <span className={px('mini suave')}>
                      {p.faixas.length === 0
                        ? 'Estoque comum (nenhuma faixa leva)'
                        : `Estoque comum às faixas de ${faixasEmTexto(p.faixas)}`}
                    </span>
                  </td>
                  {celulas(p, { tipo: 'peca', peca: p })}
                </tr>
              ))}
              {itens.length === 0 && pecas.length === 0 ? (
                <tr>
                  <td colSpan={8} className={px('suave')}>
                    {rotulosDoEstoque.vazio}
                  </td>
                </tr>
              ) : (
                itens.map((item) => {
                  const imagem = imagemDaFaixa(item.faixa_pontos, item.imagem_url)
                  const peca = pecaDaFaixa.get(item.premio_id)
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
                              {peca === undefined ? '' : ` · + 1 ${peca} (estoque comum)`}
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
                        celulas(item, { tipo: 'faixa', item })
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
              Item: <b>{nomeDoAlvo(janela.alvo)}</b>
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
                    defaultValue={totalDoAlvo(janela.alvo)}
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

/** Os números de uma linha do estoque (faixa ou peça comum). */
interface Numeros {
  readonly estoque_total: number
  readonly reservado: number
  readonly entregue: number
  readonly disponivel: number
  readonly pct_restante: number
  readonly estado: Item['estado']
}

interface PropsCelulas {
  readonly numeros: Numeros
  readonly aoRepor: (() => void) | null
  readonly aoAjustar: (() => void) | null
}

function CelulasDoEstoque({ numeros: n, aoRepor, aoAjustar }: PropsCelulas) {
  const pct = Math.max(0, Math.min(100, n.pct_restante))
  const [nivel, classe] = NIVEL[n.estado]
  return (
    <>
      <td className={px('dir')}>{numero(n.estoque_total)}</td>
      <td className={px('dir')}>{numero(n.reservado)}</td>
      <td className={px('dir')}>{numero(n.entregue)}</td>
      <td className={px('dir')}>
        <b>{numero(n.disponivel)}</b>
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
        <span className={px('mini num')}>{porcento(n.pct_restante)}</span>
      </td>
      <td>
        <span className={px('status', classe)}>{nivel}</span>
      </td>
      <td className={px('dir')}>
        <div
          className={px('linha')}
          style={{ '--g': '6px', flexWrap: 'nowrap', justifyContent: 'flex-end' } as CSSProperties}
        >
          {aoRepor === null ? null : (
            <button className={px('botao botao--peq')} type="button" onClick={aoRepor}>
              Repor
            </button>
          )}
          {aoAjustar === null ? null : (
            <button className={px('botao botao--contorno botao--peq')} type="button" onClick={aoAjustar}>
              Ajustar total
            </button>
          )}
        </div>
      </td>
    </>
  )
}
