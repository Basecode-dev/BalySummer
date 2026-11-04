/**
 * Faixas de brindes e selos da cartela (regulamento oficial 6.6, 8.2 e Anexo II; S-09). Puro: serve ao servidor, ao
 * cliente e aos testes.
 *
 * Fase 1: as 8 faixas do regulamento, com o progresso pelo acumulado. Fase 2 (S-09, R2 item 4): a `cartela` nova
 * devolve `faixas` (com nome e o brinde concedido) e `montarFaixas` passa a usar a lista do servidor, sem mudar a tela.
 */

/** Regulamento 8.2: 30, 45, 60, 75, 90, 120, 150 e 200 pontos. */
export const FAIXAS_DO_REGULAMENTO = [30, 45, 60, 75, 90, 120, 150, 200] as const

/** Regulamento 6.6 e 6.9: teto de 200 pontos por CPF; o excedente se perde. */
export const TETO_DE_PONTOS = 200

/** A faixa como a `cartela` nova vai devolver (S-09, R2 item 4); só os campos que a tela usa. */
export interface FaixaDoServidor {
  readonly id: number
  readonly nome: string
  readonly faixa_pontos: number
  readonly atingida: boolean
  readonly brinde: {
    readonly protocolo: string
    readonly status: string
    readonly prazo_postagem_ate: string | null
  } | null
}

export interface FaixaNaTela {
  /** Chave estável para a lista. */
  readonly chave: string
  readonly pontos: number
  /** Nome do brinde (só com a lista do servidor; na fase 1, `null`). */
  readonly nome: string | null
  readonly atingida: boolean
  /** Pontos que faltam para a faixa (0 se atingida). */
  readonly faltam: number
  readonly brinde: FaixaDoServidor['brinde']
}

/** Acumulado mostrado: nunca negativo nem acima do teto (o excedente não conta, regulamento 6.9). */
export function acumuladoNaCartela(acumulado: number, teto: number = TETO_DE_PONTOS): number {
  if (!Number.isFinite(acumulado) || acumulado <= 0) return 0
  return Math.min(Math.floor(acumulado), teto)
}

/**
 * As faixas na ordem crescente, com o estado de cada uma pelo acumulado. Com a lista do servidor (fase 2), vale o
 * `atingida` dele (a concessão é do banco); sem ela, calcula pelo acumulado.
 */
export function montarFaixas(acumulado: number, doServidor?: readonly FaixaDoServidor[] | null): FaixaNaTela[] {
  const total = acumuladoNaCartela(acumulado)
  if (doServidor !== undefined && doServidor !== null && doServidor.length > 0) {
    return [...doServidor]
      .sort((a, b) => a.faixa_pontos - b.faixa_pontos || a.id - b.id)
      .map((f) => ({
        chave: `f${String(f.id)}`,
        pontos: f.faixa_pontos,
        nome: f.nome,
        atingida: f.atingida,
        faltam: f.atingida ? 0 : Math.max(0, f.faixa_pontos - total),
        brinde: f.brinde,
      }))
  }
  return FAIXAS_DO_REGULAMENTO.map((pontos) => ({
    chave: `p${String(pontos)}`,
    pontos,
    nome: null,
    atingida: total >= pontos,
    faltam: Math.max(0, pontos - total),
    brinde: null,
  }))
}

/** A primeira faixa ainda não atingida, ou `null` quando todas foram atingidas. */
export function proximaFaixa(faixas: readonly FaixaNaTela[]): FaixaNaTela | null {
  return faixas.find((f) => !f.atingida) ?? null
}

/** Progresso de 0 a 100 até o teto, para a barra (`role="progressbar"`). */
export function progressoAteOTeto(acumulado: number, teto: number = TETO_DE_PONTOS): number {
  return Math.round((acumuladoNaCartela(acumulado, teto) / teto) * 100)
}

export type EstadoDoSelo = 'ok' | 'analise' | 'vazio'

/** Selo `i` (de 1 ao teto): validado até o acumulado; em análise até acumulado + em análise; senão, a conquistar. */
export function estadoDoSelo(i: number, acumulado: number, emAnalise: number): EstadoDoSelo {
  const validados = acumuladoNaCartela(acumulado)
  if (i <= validados) return 'ok'
  if (i <= validados + Math.max(0, Math.floor(emAnalise))) return 'analise'
  return 'vazio'
}

/** O selo marca uma faixa (borda de destaque). */
export function seloDeFaixa(i: number, faixas: readonly number[] = FAIXAS_DO_REGULAMENTO): boolean {
  return faixas.includes(i)
}
