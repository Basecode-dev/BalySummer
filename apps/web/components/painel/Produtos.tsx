'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import type { SaidaProdutosEquipe } from '@baly/core/resgate/esquemas'
import { ativarProduto, editarProduto, historicoDoProduto, mudarPontosDoProduto } from '@/lib/acoes/gestao'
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
 * gestão); a tela só monta a entrada com o SKU e o valor. "Editar" (S-17, 26/11; antes, 09/11, "Mudar nome"): o nome
 * e a embalagem; vale na hora no cadastro de cupom e nos históricos, e cada campo que muda gera alerta à gestão.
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
  const [editando, setEditando] = useState<Produto | null>(null)

  function abrirEdicao(produto: Produto) {
    setFalha(null)
    setEditando(produto)
  }

  async function salvarEdicao(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (editando === null) return
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const sku = editando.sku
    const r = await executar(() => editarProduto(sku, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    avisar(avisoDaEdicao(r.dados))
    setEditando(null)
    router.refresh()
  }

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
                      <div className={px('linha')} style={{ ...g('8px'), justifyContent: 'flex-end' }}>
                        <button
                          className={px('botao botao--contorno botao--peq')}
                          type="button"
                          onClick={() => {
                            abrirEdicao(p)
                          }}
                        >
                          Editar
                        </button>
                        <button
                          className={px('botao botao--contorno botao--peq')}
                          type="button"
                          onClick={() => void abrir(p)}
                        >
                          Mudar pontos
                        </button>
                      </div>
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

      <Folha
        aberta={editando !== null}
        titulo="Editar produto"
        aoFechar={() => {
          setEditando(null)
        }}
      >
        {editando === null ? null : (
          <>
            <p>
              <b>
                {editando.nome} {editando.embalagem}
              </b>{' '}
              · <span className={px('mono mini')}>{editando.sku}</span>
            </p>
            <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void salvarEdicao(e)} noValidate>
              {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
              <Campo
                id="pn"
                rotulo="Nome do produto"
                name="nome"
                type="text"
                placeholder="De 2 a 80 caracteres"
                minLength={2}
                maxLength={80}
                autoComplete="off"
                required
                defaultValue={editando.nome}
                erro={erroDoCampo(falha, 'nome')}
              />
              <Campo
                id="pe"
                rotulo="Embalagem"
                name="embalagem"
                type="text"
                placeholder="Ex.: 473 ml, 2 L"
                minLength={1}
                maxLength={40}
                autoComplete="off"
                required
                defaultValue={editando.embalagem}
                dica="Vale na hora no cadastro de cupom, na moderação e nos históricos. Os pontos e o SKU não mudam, e a lista da página inicial é fixa."
                erro={erroDoCampo(falha, 'embalagem')}
              />
              <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
                Salvar
              </button>
            </form>
          </>
        )}
      </Folha>
    </>
  )
}

/** O aviso depois de salvar: o que mudou (o nome, a embalagem ou os dois) ou que já estava assim. */
export function avisoDaEdicao(d: {
  readonly nome_antes: string
  readonly nome_depois: string
  readonly embalagem_antes: string
  readonly embalagem_depois: string
}): string {
  const nome = d.nome_antes !== d.nome_depois
  const embalagem = d.embalagem_antes !== d.embalagem_depois
  if (nome && embalagem) return 'Nome e embalagem alterados.'
  if (nome) return 'Nome alterado.'
  if (embalagem) return 'Embalagem alterada.'
  return 'O produto já estava assim.'
}
