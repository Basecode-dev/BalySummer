import type { IDADES_DA_FILA } from '@baly/core/painel/esquemas'
import { numero } from './datas.ts'
import { DIAS_CRITICOS, DIAS_DE_ALERTA } from './prazo.ts'

/**
 * A conta dos gráficos da tela "Resumo" (12/11): escala com máximo "redondo", marcas do eixo, pontos da linha,
 * porcentagens e textos em pt-BR. Puro (sem React e sem relógio): os componentes de `components/painel/graficos/` só
 * desenham o que sai daqui, e o teste confere a conta. As posições saem em porcentagem (0 a 100) do espaço do gráfico:
 * o SVG usa `viewBox="0 0 100 100"` esticado na largura do cartão, e os textos ficam em HTML com tamanho fixo (legíveis
 * no celular, sem rolagem horizontal).
 */

export interface Escala {
  /** O topo do eixo: múltiplo do passo, nunca menor que o maior valor. */
  readonly maximo: number
  readonly passo: number
  /** De 0 ao máximo, de passo em passo. */
  readonly marcas: readonly number[]
}

/** Passos "redondos" dentro de cada ordem de grandeza (1, 2, 2,5, 5 e 10 vezes 10ⁿ). */
const PASSOS = [1, 2, 2.5, 5, 10] as const

/**
 * Máximo "redondo" e marcas do eixo para contagens, com cerca de `divisoes` intervalos. O passo é sempre inteiro (não
 * existe meio cupom) e nunca menor que 1; sem valor positivo, o eixo vai de 0 a 1 (o gráfico mostra "Sem dados").
 */
export function escala(maior: number, divisoes = 4): Escala {
  const alvo = Number.isFinite(maior) && maior > 0 ? maior : 1
  const bruto = alvo / Math.max(1, Math.floor(divisoes))
  let passo = 1
  if (bruto > 1) {
    let ordem = 10 ** Math.floor(Math.log10(bruto))
    // O log10 de uma potência de 10 pode errar por um fio: acerta a ordem de grandeza na mão.
    if (ordem * 10 <= bruto) ordem *= 10
    if (ordem > bruto) ordem /= 10
    passo = ordem * 10
    for (const p of PASSOS) {
      const candidato = p * ordem
      if (candidato >= bruto && Number.isInteger(candidato)) {
        passo = candidato
        break
      }
    }
  }
  const maximo = passo * Math.ceil(alvo / passo)
  const marcas = Array.from({ length: Math.round(maximo / passo) + 1 }, (_, i) => i * passo)
  return { maximo, passo, marcas }
}

/** Onde o valor cai no eixo, de 0 a 100 (fora do eixo, preso nas pontas; eixo sem tamanho, 0). */
export function posicao(valor: number, maximo: number): number {
  if (!Number.isFinite(valor) || !Number.isFinite(maximo) || maximo <= 0) return 0
  return arredondar(Math.min(100, Math.max(0, (valor / maximo) * 100)), 2)
}

/** O x de cada ponto, de 0 a 100: o primeiro na borda esquerda, o último na direita; um ponto só, no meio. */
export function posicaoX(indice: number, total: number): number {
  if (total <= 1) return 50
  return arredondar((indice / (total - 1)) * 100, 2)
}

export interface Ponto {
  readonly x: number
  readonly y: number
}

/** Os pontos da linha no espaço 0–100 do SVG (y para baixo: o 0 do eixo fica embaixo, em y = 100). */
export function pontosDaLinha(valores: readonly number[], maximo: number): Ponto[] {
  return valores.map((valor, i) => ({ x: posicaoX(i, valores.length), y: arredondar(100 - posicao(valor, maximo), 2) }))
}

/** O atributo `points` do `<polyline>` (ponto decimal, como o SVG pede). */
export function textoDosPontos(pontos: readonly Ponto[]): string {
  return pontos.map((p) => `${String(p.x)},${String(p.y)}`).join(' ')
}

/** O `points` da área sob a linha: a linha e as duas pontas no chão. */
export function textoDaArea(pontos: readonly Ponto[]): string {
  const primeiro = pontos[0]
  const ultimo = pontos.at(-1)
  if (primeiro === undefined || ultimo === undefined) return ''
  return `${textoDosPontos(pontos)} ${String(ultimo.x)},100 ${String(primeiro.x)},100`
}

/**
 * Quais posições do eixo x ganham rótulo: no máximo `quantos`, espalhados, sempre com a primeira e a última (31 dias →
 * 5 datas; mais que isso embola no celular).
 */
export function indicesDosRotulos(total: number, quantos = 5): number[] {
  if (total <= 0) return []
  if (total <= quantos) return Array.from({ length: total }, (_, i) => i)
  if (quantos <= 1) return [total - 1]
  const indices = Array.from({ length: quantos }, (_, i) => Math.round((i * (total - 1)) / (quantos - 1)))
  return [...new Set(indices)]
}

/** Parte sobre o todo, de 0 a 100 com 1 casa; sem base (todo zero), `null`. */
export function porcentagem(parte: number, todo: number): number | null {
  if (!Number.isFinite(parte) || !Number.isFinite(todo) || todo <= 0) return null
  return arredondar(Math.min(100, Math.max(0, (parte / todo) * 100)), 1)
}

const PORCENTO = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
const UMA_CASA = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const COMPACTO = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

/** "42,5%"; sem base, "—". */
export function textoPorcento(pct: number | null): string {
  return pct === null || !Number.isFinite(pct) ? '—' : PORCENTO.format(pct / 100)
}

/** Até 9.999 por extenso ("1.500"); daí em diante, curto ("15 mil", "1,5 mi"). */
export function numeroCurto(valor: number): string {
  return Math.abs(valor) < 10_000 ? numero(valor) : COMPACTO.format(valor)
}

/** A partir daqui, o número de um cartão de KPI sai curto: "18.765.432" não cabe na fonte de 28 px do cartão. */
export const CURTO_NO_CARTAO = 1_000_000

export interface NumeroDoCartao {
  /** O que o cartão mostra: por extenso até 999.999 ("123.456"); daí em diante, curto ("18,8 mi"). */
  readonly texto: string
  /** Sempre por extenso ("18.765.432"): a dica (`title`) e o leitor de tela quando o texto é curto. */
  readonly completo: string
}

/** O número de um cartão de KPI: inteiro com separador até 999.999; a partir de 1 milhão, curto, com o completo à parte. */
export function numeroDoCartao(valor: number): NumeroDoCartao {
  const completo = numero(valor)
  return { texto: Math.abs(valor) < CURTO_NO_CARTAO ? completo : COMPACTO.format(valor), completo }
}

/** Os rótulos do eixo num estilo só: se o topo passa de 9.999, todos curtos; senão, todos por extenso. */
export function rotulosDoEixo(marcas: readonly number[]): string[] {
  const curto = marcas.some((m) => Math.abs(m) >= 10_000)
  return marcas.map((m) => (curto ? COMPACTO.format(m) : numero(m)))
}

/** Duração em horas (do envio à decisão): "5,3 h" até 2 dias; depois, "3,2 dias". Sem valor, "—". */
export function textoDeHoras(horas: number | null): string {
  if (horas === null || !Number.isFinite(horas)) return '—'
  return horas < 48 ? `${UMA_CASA.format(horas)} h` : `${UMA_CASA.format(horas / 24)} dias`
}

/** Um dia `AAAA-MM-DD` (sem fuso) como "05/11"; o que não for dia volta como veio. */
export function diaMesDoDia(dia: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(dia)
  return m === null ? dia : `${m[2] ?? ''}/${m[1] ?? ''}`
}

/** As maiores primeiro (cópia; empate mantém a ordem que veio). */
export function maioresPrimeiro<T>(itens: readonly T[], valor: (item: T) => number): T[] {
  return [...itens].sort((a, b) => valor(b) - valor(a))
}

/** Há o que desenhar? Lista vazia ou só zeros: não (o gráfico mostra "Sem dados ainda"). */
export function temDados(valores: readonly number[]): boolean {
  return valores.some((v) => Number.isFinite(v) && v > 0)
}

/**
 * "0 a 49 pontos", "200 pontos ou mais" ("1 ponto ou mais"); faixa de um valor só: "Sem pontos" (o 0), "1 ponto",
 * "50 pontos".
 */
export function rotuloDaFaixaDePontos(de: number, ate: number | null): string {
  const unidade = de === 1 ? 'ponto' : 'pontos'
  if (ate === null) return `${numero(de)} ${unidade} ou mais`
  if (de !== ate) return `${numero(de)} a ${numero(ate)} pontos`
  if (de === 0) return 'Sem pontos'
  return `${numero(de)} ${unidade}`
}

/**
 * O cálculo da madrugada roda às 00:01 de São Paulo e cobre até o dia anterior (qualquer cálculo feito no dia D cobre
 * até D−1, inclusive o primeiro, que a migração faz na hora do `aplicar`). Esta é a folga, depois da meia-noite, para
 * o das 00:01 terminar; passada ela, o último cálculo tem de ser de hoje.
 */
export const MINUTOS_DE_FOLGA_DA_MADRUGADA = 15

/** "calculando": ainda não houve o 1º cálculo; "atrasado": o último não é de hoje (em São Paulo); "em_dia": o resto. */
export type EstadoDaMadrugada = 'calculando' | 'em_dia' | 'atrasado'

const DIA_EM_SAO_PAULO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** `AAAA-MM-DD` do dia em São Paulo (comparável como texto). */
function diaEmSaoPaulo(ms: number): string {
  const partes = DIA_EM_SAO_PAULO.formatToParts(ms)
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${parte('year')}-${parte('month')}-${parte('day')}`
}

/**
 * O cálculo da madrugada (totais até ontem, dias fechados e distribuições) está em dia? Pelo dia que ele cobre, não
 * pela idade: passados 15 min da meia-noite de São Paulo, o último tem de ser de hoje, senão o dia que acabou de fechar
 * falta nos totais e na série. Conta contra o `atualizado_em` do instantâneo, nunca contra o relógio de quem abre a
 * tela. Data que não se lê conta como atrasada (melhor avisar à toa que calar).
 */
export function estadoDaMadrugada(noturnoEm: string | null, atualizadoEm: string): EstadoDaMadrugada {
  if (noturnoEm === null) return 'calculando'
  const noite = Date.parse(noturnoEm)
  const agora = Date.parse(atualizadoEm)
  if (!Number.isFinite(noite) || !Number.isFinite(agora)) return 'atrasado'
  const hoje = diaEmSaoPaulo(agora - MINUTOS_DE_FOLGA_DA_MADRUGADA * 60_000)
  return diaEmSaoPaulo(noite) < hoje ? 'atrasado' : 'em_dia'
}

export type IdadeDaFila = (typeof IDADES_DA_FILA)[number]

/**
 * As faixas de idade da fila, em dias úteis desde o envio. Os 10 dias úteis são uma referência interna da análise: o
 * regulamento vs3 (4.3) não tem mais prazo de validação (S-12; P-288).
 */
export const ROTULOS_DA_IDADE: Readonly<Record<IdadeDaFila, string>> = {
  '0-1': 'Até 1 dia útil',
  '2-3': '2 a 3 dias úteis',
  '4-5': '4 a 5 dias úteis',
  '6-10': '6 a 10 dias úteis',
  mais_de_10: 'Mais de 10 (fora do prazo)',
}

/** S-18 (26/11): a idade da fila em dias úteis, um por barra ("0 dias úteis", "1 dia útil", "12 dias úteis"). */
export function textoDeDiasUteis(n: number): string {
  return n === 1 ? '1 dia útil' : `${numero(n)} dias úteis`
}

/**
 * S-18: um dia de prazo de postagem (dias corridos, como a barra da tela de Entregas: os que faltam, o de hoje conta;
 * negativo depois do prazo): "Atrasados há 2 dias", "Vencem agora", "Vencem em 1 dia", "Vencem em 30 dias".
 */
export function rotuloDoDiaDePrazo(dias: number): string {
  if (dias < 0) return `Atrasados há ${numero(-dias)} ${dias === -1 ? 'dia' : 'dias'}`
  if (dias === 0) return 'Vencem agora'
  return `Vencem em ${numero(dias)} ${dias === 1 ? 'dia' : 'dias'}`
}

export type NivelDoDiaDePrazo = 'atrasado' | 'critico' | 'alerta' | 'ok'

/** S-18: o nível do dia de prazo, com os limites da tela de Entregas (até 3 dias crítico, até 7 alerta). */
export function nivelDoDiaDePrazo(dias: number): NivelDoDiaDePrazo {
  if (dias < 0) return 'atrasado'
  if (dias <= DIAS_CRITICOS) return 'critico'
  return dias <= DIAS_DE_ALERTA ? 'alerta' : 'ok'
}

export interface Fatia {
  /** Onde começa, de 0 a 100. */
  readonly inicio: number
  readonly largura: number
}

/**
 * Uma barra dividida em partes, cada uma do tamanho do seu valor sobre a `base` (sem base, a soma). Valor negativo ou
 * zero não ocupa espaço; com a base menor que a soma, a soma vira a base (nada passa de 100%).
 */
export function fatias(valores: readonly number[], base?: number): Fatia[] {
  const limpos = valores.map((v) => (Number.isFinite(v) && v > 0 ? v : 0))
  const soma = limpos.reduce((total, v) => total + v, 0)
  const todo = Math.max(soma, base !== undefined && Number.isFinite(base) ? base : 0)
  let inicio = 0
  return limpos.map((v) => {
    const largura = todo === 0 ? 0 : arredondar((v / todo) * 100, 2)
    const fatia = { inicio: arredondar(inicio, 2), largura }
    inicio += largura
    return fatia
  })
}

export interface BrindeNaBarra {
  readonly disponivel: number
  readonly em_conferencia: number
  readonly com_logistica: number
  readonly enviados: number
  readonly entregues: number
  readonly estoque_total: number
}

export const ESTADOS_DO_BRINDE = ['disponivel', 'em_conferencia', 'com_logistica', 'enviados', 'entregues'] as const
export type EstadoDoBrinde = (typeof ESTADOS_DO_BRINDE)[number]

export interface BarraDoBrinde {
  readonly fatias: Readonly<Record<EstadoDoBrinde, Fatia>>
  /** Quanto da barra é estoque ainda livre (0 quando o concedido já passou do estoque). */
  readonly livre: number
  /** Onde fica o fim do estoque quando o concedido passou dele (a marca do limite); senão, `null`. */
  readonly limite: number | null
}

/**
 * A barra de um brinde por faixa: os estados empilhados sobre o estoque total; o resto da barra é o estoque livre.
 * Concedido acima do estoque: a barra vai até o concedido e marca onde o estoque acabou.
 */
export function barraDoBrinde(b: BrindeNaBarra): BarraDoBrinde {
  const valores = ESTADOS_DO_BRINDE.map((estado) => b[estado])
  const partes = fatias(valores, b.estoque_total)
  const fatia = (i: number): Fatia => partes[i] ?? { inicio: 0, largura: 0 }
  const soma = valores.reduce((total, v) => total + Math.max(0, v), 0)
  const usado = partes.reduce((total, f) => total + f.largura, 0)
  return {
    fatias: {
      disponivel: fatia(0),
      em_conferencia: fatia(1),
      com_logistica: fatia(2),
      enviados: fatia(3),
      entregues: fatia(4),
    },
    livre: b.estoque_total > 0 ? arredondar(Math.max(0, 100 - usado), 2) : 0,
    limite: soma > b.estoque_total ? posicao(b.estoque_total, soma) : null,
  }
}

export interface SerieParaDescrever {
  readonly nome: string
  readonly valores: readonly number[]
}

/**
 * O resumo de um gráfico de linhas para o leitor de tela (`aria-label`): o período e, de cada série, o total e o dia
 * de pico. Ex.: "De 13/10 a 12/11. Enviados: 1.234 no período, pico de 120 em 05/11."
 */
export function descreverSeries(dias: readonly string[], series: readonly SerieParaDescrever[]): string {
  const primeiro = dias[0]
  const ultimo = dias.at(-1)
  if (primeiro === undefined || ultimo === undefined) return 'Sem dados ainda.'
  const periodo = `De ${diaMesDoDia(primeiro)} a ${diaMesDoDia(ultimo)}.`
  const partes = series.map((s) => {
    const total = s.valores.reduce((soma, v) => soma + v, 0)
    let pico = 0
    s.valores.forEach((v, i) => {
      if (v > (s.valores[pico] ?? 0)) pico = i
    })
    const maior = s.valores[pico] ?? 0
    const dia = dias[pico]
    const textoDoPico = maior > 0 && dia !== undefined ? `, pico de ${numero(maior)} em ${diaMesDoDia(dia)}` : ''
    return `${s.nome}: ${numero(total)} no período${textoDoPico}.`
  })
  return [periodo, ...partes].join(' ')
}

/** O resumo de barras para o leitor de tela: "SP: 1.234; RJ: 567." (na ordem que veio). */
export function descreverBarras(itens: readonly { readonly rotulo: string; readonly texto: string }[]): string {
  if (itens.length === 0) return 'Sem dados ainda.'
  return `${itens.map((i) => `${i.rotulo}: ${i.texto}`).join('; ')}.`
}

function arredondar(valor: number, casas: number): number {
  const fator = 10 ** casas
  return Math.round(valor * fator) / fator
}
