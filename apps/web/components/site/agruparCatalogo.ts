/**
 * Tabela de pontos da página inicial (CONTRATO-TELAS S3), a partir do `catalogo` público: agrupa os produtos ativos
 * por **linha** (as cinco do Anexo I do regulamento) e por **sabor**, com os pontos de cada apresentação. Puro e sem
 * dado inventado: o que não está no catálogo não aparece (cláusula 6.8: fora da lista não pontua).
 */

export interface ProdutoDaTabela {
  readonly sku: string
  readonly nome: string
  readonly embalagem: string
  readonly pontos: number
  readonly ordem: number
}

export type Linha = 'tradicionais' | 'sem_acucar' | 'pro' | 'free' | 'kids'

/** Na ordem e com os nomes das seções do Anexo I. */
export const LINHAS: readonly { readonly id: Linha; readonly titulo: string }[] = [
  { id: 'tradicionais', titulo: 'Baly Energy Drink: versões tradicionais' },
  { id: 'sem_acucar', titulo: 'Baly Energy Drink: versões sem açúcar' },
  { id: 'pro', titulo: 'Linha Baly Pro' },
  { id: 'free', titulo: 'Linha Baly Free' },
  { id: 'kids', titulo: 'Linha Baly Kids' },
]

export interface SaborDaTabela {
  readonly sabor: string
  /** Pontos por apresentação (chave = a embalagem, como no catálogo). */
  readonly pontos: Readonly<Record<string, number>>
}

export interface GrupoDaTabela {
  readonly linha: Linha
  readonly titulo: string
  /** As apresentações da linha, da menor para a maior. */
  readonly embalagens: readonly string[]
  readonly sabores: readonly SaborDaTabela[]
}

function primeiraMaiuscula(texto: string): string {
  return texto.charAt(0).toLocaleUpperCase('pt-BR') + texto.slice(1)
}

/** "(demais sabores)" → "Demais sabores". */
function limparSabor(texto: string): string {
  const semParenteses = texto.trim().replace(/^\((.*)\)$/, '$1')
  return primeiraMaiuscula(semParenteses.trim())
}

/** Linha e sabor pelo nome do produto ("Baly Pro Banana", "Baly Uva Verde Sem Açúcar", "Baly Kids Limão"…). */
export function classificar(nome: string): { readonly linha: Linha; readonly sabor: string } {
  const inteiro = nome.trim()
  // Sem sabor no nome ("Baly Kids"): a linha fica com o nome do produto.
  const sabor = (texto: string | undefined) => limparSabor(texto ?? '') || inteiro
  const resto = inteiro.replace(/^baly\s+/i, '')
  const prefixo = /^(pro|free|kids)\b\s*(.*)$/i.exec(resto)
  if (prefixo !== null) {
    const linha = (prefixo[1] ?? '').toLowerCase() as 'pro' | 'free' | 'kids'
    return { linha, sabor: sabor(prefixo[2]) }
  }
  const semAcucar = /^(.*?)\s+sem\s+açúcar$/i.exec(resto)
  if (semAcucar !== null) return { linha: 'sem_acucar', sabor: sabor(semAcucar[1]) }
  return { linha: 'tradicionais', sabor: sabor(resto) }
}

/** Volume em ml para ordenar as apresentações ("250 ml" < "473 ml" < "1 L" < "2 L"); sem volume, vai para o fim. */
export function volumeEmMl(embalagem: string): number {
  const m = /(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i.exec(embalagem)
  if (m === null) return Number.POSITIVE_INFINITY
  const numero = Number((m[1] ?? '').replace(',', '.'))
  return (m[2] ?? '').toLowerCase() === 'l' ? numero * 1000 : numero
}

export function montarTabelaDePontos(produtos: readonly ProdutoDaTabela[]): GrupoDaTabela[] {
  const ordenados = [...produtos].sort((a, b) => a.ordem - b.ordem || a.sku.localeCompare(b.sku))
  const porLinha = new Map<Linha, { embalagens: Set<string>; sabores: Map<string, Map<string, number>> }>()
  for (const p of ordenados) {
    const { linha, sabor } = classificar(p.nome)
    const grupo = porLinha.get(linha) ?? {
      embalagens: new Set<string>(),
      sabores: new Map<string, Map<string, number>>(),
    }
    porLinha.set(linha, grupo)
    grupo.embalagens.add(p.embalagem)
    const pontos = grupo.sabores.get(sabor) ?? new Map<string, number>()
    grupo.sabores.set(sabor, pontos)
    // Uma apresentação repetida no catálogo fica com a primeira (pela ordem do catálogo).
    if (!pontos.has(p.embalagem)) pontos.set(p.embalagem, p.pontos)
  }
  return LINHAS.flatMap(({ id, titulo }) => {
    const grupo = porLinha.get(id)
    if (grupo === undefined) return []
    const embalagens = [...grupo.embalagens].sort((a, b) => volumeEmMl(a) - volumeEmMl(b) || a.localeCompare(b))
    const sabores = [...grupo.sabores].map(([sabor, pontos]) => ({ sabor, pontos: Object.fromEntries(pontos) }))
    return [{ linha: id, titulo, embalagens, sabores }]
  })
}
