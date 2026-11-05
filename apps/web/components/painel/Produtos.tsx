'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaProdutosEquipe } from '@baly/core/resgate/esquemas'
import { ativarProduto, historicoDoProduto, mudarPontosDoProduto } from '@/lib/acoes/gestao'
import { diaMes, diaMesHora } from '@/components/app/datas'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * A aba "Produtos participantes" do `admin-catalogo.html` do colega (G1 a G3): SKU, produto, pontos, a última
 * mudança de pontos, o interruptor "Ativo" e "Mudar pontos" (a janela dele, com o histórico do SKU). Os pontos valem
 * só para cupons enviados depois da mudança (o banco congela os pontos no envio). Quem barra é o serviço (auditor e
 * gestão); a tela só monta a entrada com o SKU e o valor.
 */
type Produto = SaidaProdutosEquipe[number]
interface Historico {
  readonly pontos_antes: number
  readonly pontos_depois: number
  readonly por: string | null
  readonly em: string
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function Produtos({ itens }: { readonly itens: SaidaProdutosEquipe }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [aberto, setAberto] = useState<Produto | null>(null)
  const [historico, setHistorico] = useState<readonly Historico[] | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [ativos, setAtivos] = useState<Readonly<Record<string, boolean>>>({})

  async function abrir(produto: Produto) {
    setFalha(null)
    setHistorico(null)
    setAberto(produto)
    const r = await executar(() => historicoDoProduto(produto.sku))
    setHistorico(r.ok ? r.dados : [])
  }

  async function salvar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (aberto === null) return
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const sku = aberto.sku
    const r = await executar(() => mudarPontosDoProduto(sku, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar('Pontos alterados. Vale para cupons enviados a partir de agora.')
    setAberto(null)
    router.refresh()
  }

  async function alternar(produto: Produto, ligado: boolean) {
    setAtivos((a) => ({ ...a, [produto.sku]: ligado }))
    const r = await executar(() => ativarProduto(produto.sku, ligado))
    if (!r.ok) {
      setAtivos((a) => ({ ...a, [produto.sku]: !ligado }))
      avisar(r.mensagem, { erro: true })
      return
    }
    avisar(r.dados.ativo ? 'Produto ativado.' : 'Produto desativado.')
    router.refresh()
  }

  return (
    <>
      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Produto</th>
                <th className={px('dir')}>Pontos</th>
                <th>Última mudança</th>
                <th>Ativo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {itens.map((p) => {
                const nome = `${p.nome} ${p.embalagem}`
                const ligado = ativos[p.sku] ?? p.ativo
                return (
                  <tr key={p.sku}>
                    <td className={px('mono mini')}>{p.sku}</td>
                    <td>{nome}</td>
                    <td className={px('dir')}>{p.pontos}</td>
                    <td className={px('mini suave')}>
                      {p.pontos_alterados === null
                        ? '—'
                        : `${diaMes(p.pontos_alterados.em)}${p.pontos_alterados.por === null ? '' : ` · ${p.pontos_alterados.por}`}`}
                    </td>
                    <td>
                      <label className={px('interruptor')}>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={ligado}
                          aria-label={`Ativo: ${nome}`}
                          onChange={(e) => void alternar(p, e.currentTarget.checked)}
                        />
                        <span />
                      </label>
                    </td>
                    <td className={px('dir')}>
                      <button
                        className={px('botao botao--contorno botao--peq')}
                        type="button"
                        onClick={() => void abrir(p)}
                      >
                        Mudar pontos
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className={px('mini suave')}>Mudar pontos vale só para cupons enviados depois da mudança.</p>

      <Folha
        aberta={aberto !== null}
        titulo="Mudar pontos"
        aoFechar={() => {
          setAberto(null)
        }}
      >
        {aberto === null ? null : (
          <>
            <p>
              <b>
                {aberto.nome} {aberto.embalagem}
              </b>{' '}
              · <span className={px('mono mini')}>{aberto.sku}</span>
            </p>
            <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void salvar(e)} noValidate>
              {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              <Campo
                id="pp"
                rotulo="Pontos por unidade"
                name="pontos"
                type="number"
                placeholder="1 a 1.000"
                min={1}
                max={1000}
                inputMode="numeric"
                autoComplete="off"
                required
                defaultValue={aberto.pontos}
                dica="A pontuação segue o item 6.1 do regulamento. Só altere junto com uma nova versão do regulamento."
                erro={erroDoCampo(falha, 'pontos')}
              />
              <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
                Salvar
              </button>
            </form>
            <h3>Histórico</h3>
            {historico === null ? (
              <p className={px('peq suave')} role="status">
                Carregando…
              </p>
            ) : (
              <div className={px('rolagem')}>
                <table className={px('tabela')}>
                  <thead>
                    <tr>
                      <th className={px('dir')}>Antes</th>
                      <th className={px('dir')}>Depois</th>
                      <th>Por</th>
                      <th>Quando</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historico.map((h, i) => (
                      <tr key={`${h.em}-${String(i)}`}>
                        <td className={px('dir')}>{h.pontos_antes}</td>
                        <td className={px('dir')}>{h.pontos_depois}</td>
                        <td>{h.por ?? '—'}</td>
                        <td>{diaMesHora(h.em)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Folha>
    </>
  )
}
