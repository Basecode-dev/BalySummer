'use client'

import { cx } from '@/components/app/colega'
import type { Produto, Quantidades } from '@/lib/cupom/catalogo'

/**
 * Os produtos do `app-cupom.html` do colega (K11; Anexo I do regulamento): agrupados pelos pontos por unidade
 * ("1 ponto", "2 pontos"…), cada um com o seletor de quantidade (`.qtd`). Também mostra os itens do primeiro envio no
 * reenvio (só leitura). A soma é só referência: o servidor recalcula e o auditor confere.
 */

export function nomeDoProduto(p: Pick<Produto, 'nome' | 'embalagem'>): string {
  return `${p.nome} ${p.embalagem}`.trim()
}

export function pontosPorUnidade(n: number): string {
  return n === 1 ? '1 ponto por unidade' : `${String(n)} pontos por unidade`
}

/** Os produtos agrupados pelos pontos por unidade, do menor para o maior, mantendo a ordem do catálogo. */
export function gruposPorPontos<T extends Pick<Produto, 'pontos' | 'ordem' | 'sku'>>(
  produtos: readonly T[],
): { readonly pontos: number; readonly produtos: readonly T[] }[] {
  const ordenados = [...produtos].sort((a, b) => a.ordem - b.ordem || a.sku.localeCompare(b.sku))
  const grupos = new Map<number, T[]>()
  for (const p of ordenados) {
    const lista = grupos.get(p.pontos)
    if (lista === undefined) grupos.set(p.pontos, [p])
    else lista.push(p)
  }
  return [...grupos.entries()].sort(([a], [b]) => a - b).map(([pontos, lista]) => ({ pontos, produtos: lista }))
}

export function rotuloDoGrupo(pontos: number): string {
  return pontos === 1 ? '1 ponto' : `${String(pontos)} pontos`
}

export function PassoItens({
  catalogo,
  quantidades,
  aoMudar,
}: {
  readonly catalogo: readonly Produto[]
  readonly quantidades: Quantidades
  readonly aoMudar: (sku: string, qtd: number) => void
}) {
  return (
    <div>
      {gruposPorPontos(catalogo).map((grupo) => (
        <div key={grupo.pontos} className={cx('grupo-pts')}>
          <h3>
            <i>{rotuloDoGrupo(grupo.pontos)}</i>
          </h3>
          {grupo.produtos.map((p) => {
            const nome = nomeDoProduto(p)
            const qtd = quantidades[p.sku] ?? 0
            return (
              <div key={p.sku} className={cx('produto')}>
                <div>
                  <b>{nome}</b>
                  <p className={cx('mini suave')}>{pontosPorUnidade(p.pontos)}</p>
                </div>
                <div className={cx('qtd')}>
                  <button
                    type="button"
                    aria-label={`Menos ${nome}`}
                    onClick={() => {
                      aoMudar(p.sku, Math.max(0, qtd - 1))
                    }}
                  >
                    −
                  </button>
                  <output aria-live="polite">{qtd}</output>
                  <button
                    type="button"
                    aria-label={`Mais ${nome}`}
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
    </div>
  )
}
