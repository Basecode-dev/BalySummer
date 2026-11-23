'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaModelos } from '@baly/core/resgate/esquemas'
import { MOTIVOS_DO_AJUSTE, REPOSICAO_MAXIMA } from '@baly/core/resgate/esquemas'
import { ajustarModelo, criarModelo, removerModelo, reporModelo } from '@/lib/acoes/gestao'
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
 * S-13 (P-323): os ioiôs têm um estoque comum a todas as faixas de ioiô, por modelo. A concessão reserva do estoque
 * comum; a logística escolhe o modelo na separação (o detalhe do pedido). Aqui: o estoque comum, a tabela dos modelos
 * (total, separados ou enviados, saldo), "Repor" (logística e gestão, com `idem`), "Ajustar total" (auditor e gestão,
 * com o motivo da lista fechada), "Remover" (só com saldo zero) e "Novo modelo". Quem barra é o serviço.
 */
type Modelo = SaidaModelos['modelos'][number]
type Janela =
  | { readonly tipo: 'repor' | 'ajustar'; readonly modelo: Modelo; readonly idem: string }
  | { readonly tipo: 'remover'; readonly modelo: Modelo }
  | null

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface PropsModelosDeIoio {
  readonly dados: SaidaModelos
  readonly podeRepor: boolean
  readonly podeAjustar: boolean
}

/** "30, 60, 90, 120 e 150 pontos", sem repetir (duas faixas com os mesmos pontos aparecem uma vez). */
export function faixasEmTexto(faixas: SaidaModelos['faixas']): string {
  const pontos = [...new Set(faixas.map((f) => f.faixa_pontos))].sort((a, b) => a - b).map(String)
  if (pontos.length === 0) return ''
  const ultima = pontos.pop() ?? ''
  return `${pontos.length === 0 ? ultima : `${pontos.join(', ')} e ${ultima}`} pontos`
}

export function ModelosDeIoio({ dados, podeRepor, podeAjustar }: PropsModelosDeIoio) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [falhaNovo, setFalhaNovo] = useState<FalhaDaAcao | null>(null)
  const { estoque, modelos, faixas } = dados

  function abrir(tipo: 'repor' | 'ajustar' | 'remover', modelo: Modelo) {
    setFalha(null)
    setJanela(tipo === 'remover' ? { tipo, modelo } : { tipo, modelo, idem: crypto.randomUUID() })
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (janela === null) return
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const id = janela.modelo.id
    let r
    if (janela.tipo === 'repor') {
      form.set('idem', janela.idem)
      r = await executar(() => reporModelo(id, form))
    } else if (janela.tipo === 'ajustar') {
      r = await executar(() => ajustarModelo(id, form))
    } else {
      r = await executar(() => removerModelo(id))
    }
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      if (r.erro === 'idem_reutilizado') router.refresh()
      return
    }
    avisar(
      janela.tipo === 'repor'
        ? `${janela.modelo.nome}: estoque reposto.`
        : janela.tipo === 'ajustar'
          ? `${janela.modelo.nome}: total ajustado. A gestão recebeu um alerta.`
          : `${janela.modelo.nome} removido.`,
    )
    setJanela(null)
    router.refresh()
  }

  async function criar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const form = new FormData(formulario)
    setEnviando(true)
    setFalhaNovo(null)
    const r = await executar(() => criarModelo(form))
    setEnviando(false)
    if (!r.ok) {
      setFalhaNovo(r)
      return
    }
    avisar(`Modelo ${r.dados.nome} criado, com estoque zero.`)
    formulario.reset()
    router.refresh()
  }

  const erroNome = erroDoCampo(falhaNovo, 'nome')
  const faltam = estoque.restante < 0 ? -estoque.restante : 0

  return (
    <section className={px('cartao pilha')} style={g('14px')} aria-labelledby="modelos-titulo">
      <div>
        <h2 id="modelos-titulo">Ioiôs por modelo</h2>
        <p className={px('peq suave')}>
          {faixas.length === 0
            ? 'Nenhuma faixa usa o estoque por modelo.'
            : `Estoque comum às faixas de ${faixasEmTexto(faixas)}. A logística escolhe o modelo na separação.`}
        </p>
      </div>
      <dl className={px('linha')} style={g('24px')}>
        <div>
          <dt className={px('mini suave')}>Em estoque</dt>
          <dd className={px('num')}>
            <b>{numero(estoque.em_maos)}</b>
          </dd>
        </div>
        <div>
          <dt className={px('mini suave')}>Concedidos à espera da separação</dt>
          <dd className={px('num')}>
            <b>{numero(estoque.pendentes)}</b>
          </dd>
        </div>
        <div>
          <dt className={px('mini suave')}>Restante</dt>
          <dd className={px('num')}>
            <b>{numero(estoque.restante)}</b>
          </dd>
        </div>
      </dl>
      {faltam === 0 ? null : (
        <Aviso tipo="alerta">
          Faltam {numero(faltam)} {faltam === 1 ? 'ioiô' : 'ioiôs'} para os brindes já concedidos. Reponha os modelos.
        </Aviso>
      )}

      <div className={px('rolagem')}>
        <table className={px('tabela')}>
          <caption className={px('sr')}>Modelos de ioiô e o estoque de cada um</caption>
          <thead>
            <tr>
              <th>Modelo</th>
              <th className={px('dir')}>Total</th>
              <th className={px('dir')}>Separados ou enviados</th>
              <th className={px('dir')}>Saldo</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {modelos.length === 0 ? (
              <tr>
                <td colSpan={5} className={px('suave')}>
                  Nenhum modelo cadastrado.
                </td>
              </tr>
            ) : (
              modelos.map((m) => (
                <tr key={m.id}>
                  <td>
                    <b>{m.nome}</b>
                    {m.ativo ? null : <span className={px('mini suave')}> · removido (unidade devolvida)</span>}
                  </td>
                  <td className={px('dir')}>{numero(m.estoque_total)}</td>
                  <td className={px('dir')}>{numero(m.separado)}</td>
                  <td className={px('dir')}>
                    <b>{numero(m.disponivel)}</b>
                  </td>
                  <td className={px('dir')}>
                    <div
                      className={px('linha')}
                      style={{ '--g': '6px', flexWrap: 'nowrap', justifyContent: 'flex-end' } as CSSProperties}
                    >
                      {podeRepor && m.ativo ? (
                        <button
                          className={px('botao botao--peq')}
                          type="button"
                          onClick={() => {
                            abrir('repor', m)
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
                            abrir('ajustar', m)
                          }}
                        >
                          Ajustar total
                        </button>
                      ) : null}
                      {m.ativo ? (
                        <button
                          className={px('botao botao--texto botao--peq')}
                          type="button"
                          onClick={() => {
                            abrir('remover', m)
                          }}
                        >
                          Remover
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <form className={px('linha')} style={g('8px')} onSubmit={(e) => void criar(e)} noValidate>
        <div className={px('campo', erroNome !== null && 'campo--erro')} style={{ flex: '1 1 240px' }}>
          <label htmlFor="novo-modelo">Novo modelo</label>
          <input
            className={px('entrada')}
            id="novo-modelo"
            name="nome"
            type="text"
            placeholder="Ex.: Uva Verde"
            minLength={2}
            maxLength={60}
            autoComplete="off"
            required
            aria-invalid={erroNome === null ? undefined : true}
          />
          {erroNome === null ? null : <p className={px('campo__erro')}>{erroNome}</p>}
        </div>
        <div style={{ alignSelf: 'flex-end' }}>
          <button className={px('botao botao--contorno')} type="submit" disabled={enviando}>
            Adicionar modelo
          </button>
        </div>
      </form>
      {falhaNovo === null || falhaNovo.campos !== undefined ? null : <Aviso tipo="erro">{falhaNovo.mensagem}</Aviso>}

      <Folha
        aberta={janela !== null}
        titulo={
          janela?.tipo === 'ajustar'
            ? 'Ajustar o total do modelo'
            : janela?.tipo === 'remover'
              ? 'Remover modelo'
              : 'Repor modelo'
        }
        aoFechar={() => {
          setJanela(null)
        }}
      >
        {janela === null ? null : (
          <>
            <p>
              Modelo: <b>{janela.modelo.nome}</b>
            </p>
            <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void enviar(e)} noValidate>
              {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              {janela.tipo === 'repor' ? (
                <Campo
                  id="qtd-modelo"
                  rotulo="Quantidade a adicionar"
                  name="quantidade"
                  type="number"
                  placeholder="50"
                  min={1}
                  max={REPOSICAO_MAXIMA}
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  erro={erroDoCampo(falha, 'quantidade')}
                />
              ) : janela.tipo === 'ajustar' ? (
                <>
                  <Campo
                    id="total-modelo"
                    rotulo="Novo total"
                    name="estoque_total"
                    type="number"
                    min={janela.modelo.separado}
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    defaultValue={janela.modelo.estoque_total}
                    dica={`Para descontar, diminua o total. Não pode ficar abaixo de ${numero(janela.modelo.separado)} (já separados ou enviados).`}
                    erro={erroDoCampo(falha, 'estoque_total')}
                  />
                  <div className={px('campo')}>
                    <label htmlFor="motivo-modelo">{rotulosDoEstoque.motivo}</label>
                    <select id="motivo-modelo" name="motivo" className={px('entrada')} defaultValue="">
                      <option value="">{rotulosDoEstoque.sem_motivo}</option>
                      {MOTIVOS_DO_AJUSTE.map((m) => (
                        <option key={m} value={m}>
                          {rotulosDoEstoque.motivos[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : (
                <p className={px('peq')}>
                  {janela.modelo.disponivel > 0
                    ? `Este modelo ainda tem ${numero(janela.modelo.disponivel)} em estoque: ajuste o total para os já separados antes de remover.`
                    : janela.modelo.separado > 0
                      ? 'O modelo sai da lista e da separação. Como já foi usado em pedidos, o histórico fica.'
                      : 'O modelo sai da lista e da separação.'}
                </p>
              )}
              <button
                className={px('botao botao--bloco')}
                type="submit"
                disabled={enviando || (janela.tipo === 'remover' && janela.modelo.disponivel > 0)}
              >
                {janela.tipo === 'repor' ? 'Repor' : janela.tipo === 'ajustar' ? 'Salvar' : 'Remover modelo'}
              </button>
            </form>
          </>
        )}
      </Folha>
    </section>
  )
}
