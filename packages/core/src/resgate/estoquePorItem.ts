/**
 * S-28 (P-371): a seção "Estoque por item" da tela do Estoque, para a Baly apresentar quando pede mais compras. Junta o
 * que as leituras do estoque já trazem num item físico por linha:
 *
 * - cada **peça comum** (o fardo de Baly Limão, das faixas de 45, 75 e 200): os números da peça;
 * - cada **faixa com estoque próprio** (Energito, Minicooler, o kit): os números da faixa, que contam a outra peça;
 * - o **ioiô**, uma linha só para as faixas por modelo: o total dos modelos, os separados mais os concedidos à espera da
 *   separação, e o entregue das faixas.
 *
 * Prometido = brindes já concedidos (entregues ou não); livre = comprado − prometido (negativo: "faltam N"). O farol é
 * pelo % livre; o "Dura" (por quanto tempo o livre dá no ritmo das concessões dos últimos 14 dias) é só informação.
 * Módulo puro: serve à tela e à CLI (`estoque por-item`). Não decide nada sobre o brinde: o direito não depende de
 * estoque (regulamento 2.5).
 */
import type { SaidaEstoqueListar, SaidaModelos, SaidaPecas, SaidaRitmo } from './esquemas.ts'

export type Farol = 'verde' | 'amarelo' | 'vermelho'

/** Os limites do farol, em % livre: verde a partir de 30%, amarelo a partir de 10%; abaixo, vermelho. */
export const LIMITES_DO_FAROL = { verde: 30, amarelo: 10 } as const

export const NOME_DO_IOIO = 'Ioiô Baly (todos os modelos)'

/** O nome de cada cor, nos quadros, nas pílulas e na CLI. */
export const ROTULO_DO_FAROL: Readonly<Record<Farol, string>> = {
  vermelho: 'Comprar já',
  amarelo: 'Atenção',
  verde: 'Em dia',
}

export type Dura =
  /** Sem a leitura do ritmo (o banco antes do `aplicar`). */
  | { readonly tipo: 'sem_ritmo' }
  /** Livre zero ou negativo. */
  | { readonly tipo: 'ja_falta' }
  /** Nenhuma concessão no período. */
  | { readonly tipo: 'sem_saida'; readonly dias: number }
  | { readonly tipo: 'menos_de_1_semana' }
  | { readonly tipo: 'semanas'; readonly semanas: number }

export interface ItemDoEstoque {
  /** `peca:<id>`, `faixa:<premio_id>` ou `ioio`. */
  readonly chave: string
  readonly tipo: 'peca' | 'faixa' | 'ioio'
  readonly nome: string
  /** Os pontos das faixas que levam o item, sem repetir e em ordem. */
  readonly faixas: readonly number[]
  /** Faixa com estoque próprio que está fora do site (só entra com números). */
  readonly inativa: boolean
  readonly comprado: number
  readonly prometido: number
  readonly entregue: number
  readonly livre: number
  /** Livre sobre comprado, em %, com uma casa, truncado (29,96 fica 29,9: o texto não contradiz o farol). */
  readonly pct_livre: number | null
  readonly farol: Farol
  /** As concessões não canceladas do item no período do ritmo; nulo sem a leitura. */
  readonly concedidos_no_periodo: number | null
  readonly dura: Dura
}

export interface EstoquePorItem {
  readonly itens: readonly ItemDoEstoque[]
  /** As chaves dos itens de cada cor, na ordem da lista (os quadros do topo). */
  readonly quadros: Readonly<Record<Farol, readonly string[]>>
  /** A janela do ritmo; nula sem a leitura. */
  readonly ritmo: { readonly dias: number; readonly desde: string } | null
}

export interface EntradaDoEstoquePorItem {
  readonly faixas: SaidaEstoqueListar
  /** Vazio antes da fardo_comum (ou se a leitura falhar). */
  readonly pecas: SaidaPecas
  /** Nulo se a leitura falhar: o ioiô fica fora (a seção dos modelos mostra o erro). */
  readonly modelos: SaidaModelos | null
  /** Nulo antes do `aplicar` da estoque_por_item (ou se a leitura falhar). */
  readonly ritmo: SaidaRitmo | null
}

/** "1 FD Baly Limão + Energito" → "Energito"; "01 FD BALY + 01 Cooler" → "Cooler"; sem "+", o nome inteiro. */
export function nomePelaRegra(nomeDaFaixa: string): string {
  const partes = nomeDaFaixa.split('+')
  const ultima = (partes.at(-1) ?? '')
    .trim()
    .replace(/^\d+\s+/, '')
    .trim()
  return partes.length > 1 && ultima.length >= 2 ? ultima : nomeDaFaixa.trim()
}

/** "faixa de 45 pontos", "faixas de 45, 75 e 200 pontos" (sem repetir, em ordem); nenhuma: vazio. */
export function textoDasFaixas(pontos: readonly number[]): string {
  const lista = [...new Set(pontos)].sort((a, b) => a - b).map(String)
  const ultima = lista.pop()
  if (ultima === undefined) return ''
  return lista.length === 0 ? `faixa de ${ultima} pontos` : `faixas de ${lista.join(', ')} e ${ultima} pontos`
}

/** O farol pelo % livre, em inteiros (sem arredondamento): nada comprado, zerado ou em falta é vermelho. */
export function farolDe(comprado: number, livre: number): Farol {
  if (comprado <= 0 || livre <= 0) return 'vermelho'
  if (livre * 100 >= comprado * LIMITES_DO_FAROL.verde) return 'verde'
  if (livre * 100 >= comprado * LIMITES_DO_FAROL.amarelo) return 'amarelo'
  return 'vermelho'
}

/**
 * Por quanto tempo o livre dá, se as concessões seguirem no ritmo do período (`concedidos` em `dias`): em semanas
 * inteiras, para baixo. O "já falta" não depende do ritmo.
 */
export function duraDe(livre: number, concedidos: number | null, dias: number): Dura {
  if (livre <= 0) return { tipo: 'ja_falta' }
  if (concedidos === null) return { tipo: 'sem_ritmo' }
  if (concedidos <= 0) return { tipo: 'sem_saida', dias }
  if (livre * dias < concedidos * 7) return { tipo: 'menos_de_1_semana' }
  return { tipo: 'semanas', semanas: Math.floor((livre * dias) / (concedidos * 7)) }
}

export function textoDoDura(dura: Dura): string {
  switch (dura.tipo) {
    case 'sem_ritmo':
      return '—'
    case 'ja_falta':
      return 'já falta'
    case 'sem_saida':
      return `sem saída em ${String(dura.dias)} dias`
    case 'menos_de_1_semana':
      return 'menos de 1 semana'
    case 'semanas':
      return `≈ ${String(dura.semanas)} ${dura.semanas === 1 ? 'semana' : 'semanas'}`
  }
}

function pctLivre(comprado: number, livre: number): number | null {
  return comprado <= 0 ? null : Math.trunc((livre * 1000) / comprado) / 10
}

interface Numeros {
  readonly chave: string
  readonly tipo: ItemDoEstoque['tipo']
  readonly nome: string
  readonly faixas: readonly SaidaEstoqueListar[number]['premio_id'][]
  readonly pontos: readonly number[]
  readonly inativa: boolean
  readonly comprado: number
  readonly prometido: number
  readonly entregue: number
}

export function estoquePorItem({ faixas, pecas, modelos, ritmo }: EntradaDoEstoquePorItem): EstoquePorItem {
  const concedidosDaFaixa = new Map((ritmo?.faixas ?? []).map((f) => [f.premio_id, f.concedidos] as const))
  const dias = ritmo?.dias ?? 14

  const brutos: Numeros[] = pecas.map((p) => ({
    chave: `peca:${String(p.id)}`,
    tipo: 'peca',
    nome: p.nome,
    faixas: p.faixas.map((f) => f.premio_id),
    pontos: p.faixas.map((f) => f.faixa_pontos),
    inativa: false,
    comprado: p.estoque_total,
    prometido: p.reservado,
    entregue: p.entregue,
  }))

  for (const f of faixas) {
    if (f.por_modelo || (!f.ativo && f.estoque_total <= 0 && f.reservado <= 0)) continue
    brutos.push({
      chave: `faixa:${String(f.premio_id)}`,
      tipo: 'faixa',
      nome: f.nome_no_estoque ?? nomePelaRegra(f.nome),
      faixas: [f.premio_id],
      pontos: [f.faixa_pontos],
      inativa: !f.ativo,
      comprado: f.estoque_total,
      prometido: f.reservado,
      entregue: f.entregue,
    })
  }

  const doIoio = faixas.filter((f) => f.por_modelo)
  if (modelos !== null && (doIoio.length > 0 || modelos.faixas.length > 0 || modelos.estoque.total > 0)) {
    brutos.push({
      chave: 'ioio',
      tipo: 'ioio',
      nome: NOME_DO_IOIO,
      faixas: doIoio.map((f) => f.premio_id),
      pontos: [...doIoio.map((f) => f.faixa_pontos), ...modelos.faixas.map((f) => f.faixa_pontos)],
      inativa: false,
      comprado: modelos.estoque.total,
      prometido: modelos.estoque.separado + modelos.estoque.pendentes,
      entregue: doIoio.reduce((soma, f) => soma + f.entregue, 0),
    })
  }

  const itens = brutos.map((b): ItemDoEstoque => {
    const livre = b.comprado - b.prometido
    const concedidos = ritmo === null ? null : b.faixas.reduce((soma, id) => soma + (concedidosDaFaixa.get(id) ?? 0), 0)
    return {
      chave: b.chave,
      tipo: b.tipo,
      nome: b.nome,
      faixas: [...new Set(b.pontos)].sort((a, c) => a - c),
      inativa: b.inativa,
      comprado: b.comprado,
      prometido: b.prometido,
      entregue: b.entregue,
      livre,
      pct_livre: pctLivre(b.comprado, livre),
      farol: farolDe(b.comprado, livre),
      concedidos_no_periodo: concedidos,
      dura: duraDe(livre, concedidos, dias),
    }
  })

  const chavesDa = (cor: Farol) => itens.filter((i) => i.farol === cor).map((i) => i.chave)
  return {
    itens,
    quadros: { vermelho: chavesDa('vermelho'), amarelo: chavesDa('amarelo'), verde: chavesDa('verde') },
    ritmo: ritmo === null ? null : { dias: ritmo.dias, desde: ritmo.desde },
  }
}
