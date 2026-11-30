'use client'

import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { MOTIVO_MAXIMO, MOTIVO_MINIMO } from '@baly/core/moderacao/esquemas'
import type { SaidaCupomDaEquipe } from '@baly/core/moderacao/esquemas'
import { corrigirPontos } from '@/lib/acoes/participantes'
import { correcaoDePontosEnviavel, previaDaCorrecao, textoDaFalhaDaCorrecao } from '@/lib/equipe/participantes'
import { preencher, rotulosDaPlanilha as R } from '@/lib/mensagens'

/**
 * O quadro "Corrigir pontos" do cupom aprovado (S-26), **só para a gestão** e só quando o banco diz que pode (quem decide
 * se aparece é a página, pelo papel da sessão e pelo `pode_corrigir` do banco; o núcleo e o banco conferem tudo de
 * novo). A gestão deixa os itens como estão na foto (trocar o produto, mudar a quantidade, tirar ou pôr um item; sem
 * itens, o cupom é estornado), vê os pontos novos e a diferença e, antes de confirmar, o que a correção faz com o saldo
 * e com os brindes de faixa (pela prévia do banco). A justificativa de 10 a 200 caracteres fica fora da auditoria; a
 * confirmação explícita diz que não tem volta. O botão fica desligado até a foto carregar nesta tela (o banco exige a foto
 * vista por quem corrige). Os produtos e os pontos deles neste cupom (D14: os do envio) vêm da prévia do banco, a mesma
 * conta que ele faz ao corrigir; o teto por cupom, quando existe, também.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface PropsCorrigirPontos {
  readonly protocolo: string
  /** Os itens como foram aprovados (a quantidade aprovada, se houve correção na moderação). */
  readonly itens: readonly { readonly sku: string; readonly qtd: number; readonly qtd_aprovada: number | null }[]
  readonly pontosAprovados: number
  /** A prévia do banco: os produtos (ativos e os do cupom, com os pontos neste cupom), o saldo, os tetos e os brindes. */
  readonly previa: NonNullable<SaidaCupomDaEquipe['correcao_previa']>
  readonly fotoVista: boolean
  /** Depois de corrigir: a tela relê o cupom. */
  readonly aoCorrigir: () => void
}

interface Linha {
  readonly chave: number
  readonly sku: string
  readonly qtd: number
}

export function CorrigirPontos({
  protocolo,
  itens,
  pontosAprovados,
  previa,
  fotoVista,
  aoCorrigir,
}: PropsCorrigirPontos) {
  const { produtos } = previa
  const avisar = useAvisos()
  const executar = useAcao()
  const [linhas, setLinhas] = useState<readonly Linha[]>(() =>
    itens.map((i, n) => ({ chave: n, sku: i.sku, qtd: i.qtd_aprovada ?? i.qtd })).filter((l) => l.qtd > 0),
  )
  const [proxima, setProxima] = useState(itens.length)
  const [justificativa, setJustificativa] = useState('')
  const [confirmado, setConfirmado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  const porSku = new Map(produtos.map((p) => [p.sku, p]))
  const soma = linhas.reduce((total, l) => total + l.qtd * (porSku.get(l.sku)?.pontos ?? 0), 0)
  // O teto por cupom (nulo hoje), como no banco: os pontos do cupom são o menor entre a soma e o teto.
  const novos = previa.teto_cupom === null ? soma : Math.min(soma, previa.teto_cupom)
  const skus = linhas.map((l) => l.sku)
  const validas =
    linhas.every((l) => porSku.has(l.sku) && l.qtd >= 1 && l.qtd <= 99) && new Set(skus).size === skus.length
  const efeito = previaDaCorrecao(previa, pontosAprovados, novos)
  const enviavel = correcaoDePontosEnviavel({
    fotoVista,
    itensValidos: validas,
    mudou: novos !== pontosAprovados,
    tetoAtingido: efeito.tetoAtingido,
    justificativa,
    confirmado,
    enviando,
  })
  const erroJustificativa = erroDoCampo(falha, 'justificativa') === null ? null : R.reavaliar_justificativa_erro
  const falhaGeral =
    falha === null || erroJustificativa !== null ? null : textoDaFalhaDaCorrecao(falha.erro, falha.mensagem)

  function mudar(chave: number, mudanca: Partial<Omit<Linha, 'chave'>>) {
    setLinhas((atuais) => atuais.map((l) => (l.chave === chave ? { ...l, ...mudanca } : l)))
  }

  function adicionar() {
    const livre = produtos.find((p) => !skus.includes(p.sku))
    if (livre === undefined) return
    setLinhas((atuais) => [...atuais, { chave: proxima, sku: livre.sku, qtd: 1 }])
    setProxima((n) => n + 1)
  }

  async function enviar() {
    if (!enviavel) return
    setEnviando(true)
    setFalha(null)
    const r = await executar(() =>
      corrigirPontos({ protocolo, itens: linhas.map(({ sku, qtd }) => ({ sku, qtd })), justificativa }),
    )
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    const d = r.dados
    avisar(
      preencher(R.ok_corrigido, {
        protocolo,
        antes: d.pontos_antes,
        depois: d.pontos_depois,
        lancamento: d.lancamento > 0 ? `+${String(d.lancamento)}` : String(d.lancamento),
      }),
    )
    aoCorrigir()
  }

  return (
    <section className={px('cartao pilha')} style={g('14px')} aria-labelledby="corrigir-titulo">
      <div className={px('linha entre')}>
        <h2 id="corrigir-titulo">{R.corrigir_titulo}</h2>
        <span className={px('status status--info')}>{R.so_gestao}</span>
      </div>
      <p className={px('peq suave')}>{R.corrigir_dica}</p>
      {falhaGeral === null ? null : (
        <Aviso tipo="erro" role="alert">
          {falhaGeral}
        </Aviso>
      )}
      <form
        className={px('pilha')}
        style={g('14px')}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void enviar()
        }}
      >
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <caption className={px('sr')}>{R.corrigir_itens}</caption>
            <thead>
              <tr>
                <th scope="col">{R.produto}</th>
                <th scope="col" className={px('dir')}>
                  {R.corrigir_qtd}
                </th>
                <th scope="col" className={px('dir')}>
                  {R.pts}
                </th>
                <th scope="col">
                  <span className={px('sr')}>{R.corrigir_tirar_coluna}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={4} className={px('suave')}>
                    {R.corrigir_sem_itens}
                  </td>
                </tr>
              ) : (
                linhas.map((l, n) => {
                  const produto = porSku.get(l.sku)
                  const rotulo = produto === undefined ? l.sku : `${produto.nome} ${produto.embalagem}`
                  return (
                    <tr key={l.chave}>
                      <td>
                        <label className={px('sr')} htmlFor={`corrigir-produto-${String(l.chave)}`}>
                          {preencher(R.corrigir_produto_de, { n: n + 1 })}
                        </label>
                        <select
                          className={px('entrada')}
                          id={`corrigir-produto-${String(l.chave)}`}
                          value={l.sku}
                          onChange={(e) => {
                            mudar(l.chave, { sku: e.target.value })
                          }}
                        >
                          {produto === undefined ? <option value={l.sku}>{l.sku}</option> : null}
                          {produtos
                            .filter((p) => p.sku === l.sku || !skus.includes(p.sku))
                            .map((p) => (
                              <option key={p.sku} value={p.sku}>
                                {preencher(R.corrigir_opcao, { nome: p.nome, embalagem: p.embalagem, n: p.pontos })}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className={px('dir')}>
                        <span className={px('qtd')} style={{ gridTemplateColumns: '34px 38px 34px' }}>
                          <button
                            type="button"
                            aria-label={preencher(R.menos, { item: rotulo })}
                            disabled={l.qtd <= 1}
                            onClick={() => {
                              mudar(l.chave, { qtd: Math.max(1, l.qtd - 1) })
                            }}
                          >
                            −
                          </button>
                          <output aria-label={preencher(R.corrigir_qtd_de, { item: rotulo })}>{l.qtd}</output>
                          <button
                            type="button"
                            aria-label={preencher(R.mais, { item: rotulo })}
                            disabled={l.qtd >= 99}
                            onClick={() => {
                              mudar(l.chave, { qtd: Math.min(99, l.qtd + 1) })
                            }}
                          >
                            +
                          </button>
                        </span>
                      </td>
                      <td className={px('dir')}>{l.qtd * (produto?.pontos ?? 0)}</td>
                      <td className={px('dir')}>
                        <button
                          type="button"
                          className={px('botao botao--contorno botao--peq')}
                          aria-label={preencher(R.corrigir_tirar, { item: rotulo })}
                          onClick={() => {
                            setLinhas((atuais) => atuais.filter((x) => x.chave !== l.chave))
                          }}
                        >
                          {R.corrigir_tirar_botao}
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <div>
          <button
            type="button"
            className={px('botao botao--contorno botao--peq')}
            disabled={linhas.length >= 50 || produtos.every((p) => skus.includes(p.sku))}
            onClick={adicionar}
          >
            {R.corrigir_adicionar}
          </button>
        </div>

        <div className={px('pilha')} style={g('6px')} aria-live="polite">
          <p className={px('peq')}>
            <b>
              {preencher(R.corrigir_total, {
                antes: pontosAprovados,
                depois: novos,
                diferenca:
                  novos > pontosAprovados ? `+${String(novos - pontosAprovados)}` : String(novos - pontosAprovados),
              })}
            </b>
          </p>
          {novos === pontosAprovados ? <p className={px('peq suave')}>{R.corrigir_igual}</p> : null}
          {novos === 0 ? <Aviso tipo="alerta">{R.corrigir_estorna}</Aviso> : null}
          {efeito.tetoAtingido ? <Aviso tipo="alerta">{R.corrigir_teto}</Aviso> : null}
          {novos !== pontosAprovados && !efeito.tetoAtingido ? (
            <p className={px('peq')}>
              {preencher(R.corrigir_saldo, {
                lancamento: efeito.lancamento > 0 ? `+${String(efeito.lancamento)}` : String(efeito.lancamento),
                acumulado: efeito.acumulado,
              })}
            </p>
          ) : null}
          {novos > pontosAprovados && !efeito.tetoAtingido ? (
            <p className={px('peq suave')}>{R.corrigir_faixas}</p>
          ) : null}
          {efeito.cancelados.length === 0 ? null : (
            <Aviso tipo="alerta">
              {preencher(R.corrigir_cancela, {
                brindes: efeito.cancelados.map((b) => preencher(R.corrigir_brinde, { ...b })).join('; '),
              })}
            </Aviso>
          )}
          {efeito.mantidos.length === 0 ? null : (
            <Aviso tipo="alerta">
              {preencher(R.corrigir_mantem, {
                brindes: efeito.mantidos.map((b) => preencher(R.corrigir_brinde, { ...b })).join('; '),
              })}
            </Aviso>
          )}
        </div>

        <div className={px('campo', erroJustificativa !== null && 'campo--erro')}>
          <label htmlFor="corrigir-justificativa">{R.reavaliar_justificativa}</label>
          <input
            className={px('entrada')}
            id="corrigir-justificativa"
            name="justificativa"
            type="text"
            placeholder={R.reavaliar_justificativa_placeholder}
            minLength={MOTIVO_MINIMO}
            maxLength={MOTIVO_MAXIMO}
            required
            autoComplete="off"
            value={justificativa}
            aria-invalid={erroJustificativa === null ? undefined : true}
            aria-describedby="corrigir-justificativa-dica"
            onChange={(e) => {
              setJustificativa(e.target.value)
            }}
          />
          <small id="corrigir-justificativa-dica">{R.reavaliar_justificativa_dica}</small>
          {erroJustificativa === null ? null : <p className={px('campo__erro')}>{erroJustificativa}</p>}
        </div>

        <label className={px('marcar')}>
          <input
            type="checkbox"
            name="confirmo"
            checked={confirmado}
            required
            onChange={(e) => {
              setConfirmado(e.target.checked)
            }}
          />
          <span>{R.corrigir_confirmo}</span>
        </label>

        {fotoVista ? null : <p className={px('peq suave')}>{R.corrigir_abra_a_foto}</p>}
        <div>
          <button className={px('botao')} type="submit" disabled={!enviavel || !validas}>
            {enviando ? R.corrigir_enviando : R.corrigir_enviar}
          </button>
        </div>
      </form>
    </section>
  )
}
