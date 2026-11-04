import type { ProdutoDoCatalogo } from '@baly/core/leituras/esquemas'

/**
 * O catálogo no passo dos produtos (contrato K11; Anexo I do regulamento): agrupado por linha, sabor e embalagem, com
 * busca. Puro. A soma dos pontos é só referência: o servidor recalcula e o auditor confere.
 */

export type Produto = Pick<ProdutoDoCatalogo, 'sku' | 'nome' | 'embalagem' | 'pontos' | 'ordem'>

export type IdDaLinha = 'tradicionais' | 'sem_acucar' | 'pro' | 'free' | 'kids'

/** As linhas do Anexo I, na ordem em que aparecem. */
export const LINHAS: readonly { readonly id: IdDaLinha; readonly titulo: string }[] = [
  { id: 'tradicionais', titulo: 'Tradicionais' },
  { id: 'sem_acucar', titulo: 'Sem Açúcar' },
  { id: 'pro', titulo: 'Baly Pro' },
  { id: 'free', titulo: 'Baly Free' },
  { id: 'kids', titulo: 'Baly Kids' },
]

export interface Sabor {
  /** O nome do produto (ex.: "Baly Tropical Sem Açúcar"). */
  readonly nome: string
  /** As embalagens desse sabor, na `ordem` do catálogo. */
  readonly produtos: readonly Produto[]
}

export interface Linha {
  readonly id: IdDaLinha
  readonly titulo: string
  readonly sabores: readonly Sabor[]
}

/** Para comparar sem acento nem caixa ("maca" acha "Maçã"). */
export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** A linha do produto pelo nome do Anexo I (Sem Açúcar/Zero, Pro, Free, Kids; o resto, Tradicionais). */
export function linhaDoProduto(nome: string): IdDaLinha {
  const n = semAcento(nome)
  if (/\bkids\b/.test(n)) return 'kids'
  if (/^baly pro\b/.test(n)) return 'pro'
  if (/^baly free\b/.test(n)) return 'free'
  if (/sem acucar|\bzero\b/.test(n)) return 'sem_acucar'
  return 'tradicionais'
}

/** Linha → sabor → embalagens, mantendo a `ordem` do catálogo dentro de cada grupo. Linhas vazias saem. */
export function agruparCatalogo(produtos: readonly Produto[]): Linha[] {
  const ordenados = [...produtos].sort((a, b) => a.ordem - b.ordem || a.sku.localeCompare(b.sku))
  const porLinha = new Map<IdDaLinha, Map<string, Produto[]>>()
  for (const p of ordenados) {
    const linha = linhaDoProduto(p.nome)
    let sabores = porLinha.get(linha)
    if (sabores === undefined) {
      sabores = new Map()
      porLinha.set(linha, sabores)
    }
    const lista = sabores.get(p.nome)
    if (lista === undefined) sabores.set(p.nome, [p])
    else lista.push(p)
  }
  const linhas: Linha[] = []
  for (const { id, titulo } of LINHAS) {
    const sabores = porLinha.get(id)
    if (sabores === undefined) continue
    linhas.push({ id, titulo, sabores: [...sabores].map(([nome, lista]) => ({ nome, produtos: lista })) })
  }
  return linhas
}

/** Só os sabores cujo nome, embalagem ou linha contém todas as palavras da busca (sem acento nem caixa). */
export function filtrarCatalogo(linhas: readonly Linha[], busca: string): Linha[] {
  const palavras = semAcento(busca)
    .split(/\s+/)
    .filter((p) => p !== '')
  if (palavras.length === 0) return [...linhas]
  const resultado: Linha[] = []
  for (const linha of linhas) {
    const sabores: Sabor[] = []
    for (const sabor of linha.sabores) {
      const produtos = sabor.produtos.filter((p) => {
        const alvo = semAcento(`${linha.titulo} ${p.nome} ${p.embalagem}`)
        return palavras.every((palavra) => alvo.includes(palavra))
      })
      if (produtos.length > 0) sabores.push({ nome: sabor.nome, produtos })
    }
    if (sabores.length > 0) resultado.push({ id: linha.id, titulo: linha.titulo, sabores })
  }
  return resultado
}

export type Quantidades = Readonly<Record<string, number>>

export const QTD_MAXIMA = 99

/** Quantidade nova dentro de 0 a 99 (inteira). */
export function limitarQuantidade(qtd: number): number {
  if (!Number.isFinite(qtd)) return 0
  return Math.min(QTD_MAXIMA, Math.max(0, Math.trunc(qtd)))
}

/** Os itens do envio (`{ sku, qtd }`, só os marcados), na ordem do catálogo. */
export function itensDoEnvio(produtos: readonly Produto[], qtds: Quantidades): { sku: string; qtd: number }[] {
  return [...produtos]
    .sort((a, b) => a.ordem - b.ordem || a.sku.localeCompare(b.sku))
    .map((p) => ({ sku: p.sku, qtd: limitarQuantidade(qtds[p.sku] ?? 0) }))
    .filter((i) => i.qtd > 0)
}

/** Unidades e soma de referência dos pontos (o servidor recalcula). */
export function somarItens(produtos: readonly Produto[], qtds: Quantidades): { unidades: number; pontos: number } {
  let unidades = 0
  let pontos = 0
  for (const p of produtos) {
    const qtd = limitarQuantidade(qtds[p.sku] ?? 0)
    unidades += qtd
    pontos += qtd * p.pontos
  }
  return { unidades, pontos }
}
