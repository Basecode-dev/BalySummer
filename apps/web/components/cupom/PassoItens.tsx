'use client'

import { useDeferredValue, useMemo, useState } from 'react'
import { Campo } from '@/components/ui/Campo'
import { classes } from '@/components/ui/classes'
import { agruparCatalogo, filtrarCatalogo, limitarQuantidade, QTD_MAXIMA, somarItens } from '@/lib/cupom/catalogo'
import type { Produto, Quantidades } from '@/lib/cupom/catalogo'
import { contagem } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './cupom.module.css'

/**
 * Passo 3 · os produtos (K11): o catálogo agrupado por linha, sabor e embalagem, com busca e *stepper* de 0 a 99. A
 * soma dos pontos é só referência (o servidor recalcula e o auditor confere); só o total é anunciado ao leitor de tela.
 */
export function PassoItens({
  catalogo,
  quantidades,
  aoMudar,
}: {
  readonly catalogo: readonly Produto[]
  readonly quantidades: Quantidades
  readonly aoMudar: (sku: string, qtd: number) => void
}) {
  const [busca, setBusca] = useState('')
  const buscaAdiada = useDeferredValue(busca)
  const linhas = useMemo(() => agruparCatalogo(catalogo), [catalogo])
  const visiveis = useMemo(() => filtrarCatalogo(linhas, buscaAdiada), [linhas, buscaAdiada])
  const { unidades, pontos } = somarItens(catalogo, quantidades)

  return (
    <div className={estilos.painel}>
      <p className={estilos.suave}>{r.itens_dica}</p>
      <Campo
        rotulo={r.itens_busca}
        nome="busca"
        tipo="search"
        autoComplete="off"
        dica={r.itens_busca_dica}
        value={busca}
        onChange={(evento) => {
          setBusca(evento.currentTarget.value)
        }}
      />
      {visiveis.length === 0 ? <p className={estilos.suave}>{r.itens_nada}</p> : null}
      {visiveis.map((linha) => (
        <section key={linha.id} className={estilos.linhaDeProdutos} aria-labelledby={`linha-${linha.id}`}>
          <h3 id={`linha-${linha.id}`}>{linha.titulo}</h3>
          {linha.sabores.map((sabor) => (
            <div key={sabor.nome} className={estilos.sabor}>
              <h4>{sabor.nome}</h4>
              {sabor.produtos.map((p) => {
                const qtd = limitarQuantidade(quantidades[p.sku] ?? 0)
                const nome = `${p.nome} ${p.embalagem}`
                return (
                  <div key={p.sku} className={estilos.produto}>
                    <div>
                      <b>{p.embalagem}</b>
                      <p className={classes(estilos.mini, estilos.suave)}>
                        {preencher(p.pontos === 1 ? r.pontos_cada : r.pontos_cada_plural, { n: p.pontos })}
                      </p>
                    </div>
                    <div className={estilos.qtd}>
                      <button
                        type="button"
                        aria-label={preencher(r.menos, { nome })}
                        disabled={qtd === 0}
                        onClick={() => {
                          aoMudar(p.sku, qtd - 1)
                        }}
                      >
                        −
                      </button>
                      <output aria-label={nome}>{qtd}</output>
                      <button
                        type="button"
                        aria-label={preencher(r.mais, { nome })}
                        disabled={qtd >= QTD_MAXIMA}
                        onClick={() => {
                          aoMudar(p.sku, qtd + 1)
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
        </section>
      ))}
      <div className={estilos.total} aria-live="polite">
        <span>{contagem(unidades, r.itens_unidade, r.itens_unidades)}</span>
        <span>
          <b className="num">{preencher(r.itens_soma, { n: pontos })}</b>
          <br />
          <span className={estilos.mini}>{r.itens_soma_dica}</span>
        </span>
      </div>
    </div>
  )
}
