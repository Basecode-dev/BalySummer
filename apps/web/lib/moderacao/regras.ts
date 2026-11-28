import { SINAIS } from '@baly/core/moderacao/esquemas'
import type { CodigoSinal, MotivoInterno, ResultadoPagina } from '@baly/core/moderacao/esquemas'

/**
 * Regras de tela da moderação (guia do front §6.12 e §A.6), puras e testadas. **Quem barra é o servidor**
 * (`pagina_pendente`, `conta_nao_aprovavel`, `correcao_invalida`…): aqui só se decide o que a tela oferece, para o
 * auditor não clicar no que vai ser recusado.
 */

/** Filtro por sinal vindo da URL (`?sinal=`): só um dos códigos do contrato. */
export function sinalValido(valor: unknown): valor is CodigoSinal {
  return typeof valor === 'string' && (SINAIS as readonly string[]).includes(valor)
}

/**
 * A ordem do "próximo cupom": o sorteio entre os 10 primeiros por risco (padrão) ou o mais antigo (P-324). Vai no
 * `?ordem=antigo` do endereço do cupom, para o próximo, pedido depois de cada decisão, seguir a mesma ordem.
 */
export type OrdemDaFila = 'risco' | 'antigo'

export function ordemValida(valor: unknown): OrdemDaFila {
  return valor === 'antigo' ? 'antigo' : 'risco'
}

/** O endereço do cupom reservado, com o filtro por sinal e a ordem que a fila estava usando. */
export function enderecoDoCupom(id: number, sinal: CodigoSinal | '', ordem: OrdemDaFila): string {
  const busca = new URLSearchParams()
  if (sinal !== '') busca.set('sinal', sinal)
  if (ordem === 'antigo') busca.set('ordem', 'antigo')
  const consulta = busca.toString()
  return `/admin/moderacao/${String(id)}${consulta === '' ? '' : `?${consulta}`}`
}

// ── Risco (contrato §1.3) ─────────────────────────────────────────────────────────────────────────────────────────
export type NivelRisco = 'baixo' | 'medio' | 'alto'

/** Risco alto: score de 40 ou mais (limiar do servidor, §4.4). Médio: de 30 a 39. */
export const RISCO_ALTO = 40
export const RISCO_MEDIO = 30

export function nivelRisco(score: number): NivelRisco {
  if (score >= RISCO_ALTO) return 'alto'
  return score >= RISCO_MEDIO ? 'medio' : 'baixo'
}

// ── Decisões permitidas pela página oficial (tabela do guia §6.12, M8) ────────────────────────────────────────────
export type Decisao = 'aprovar' | 'corrigir' | 'reprovar' | 'liberar'

export interface Permitidas {
  readonly aprovar: boolean
  readonly corrigir: boolean
  readonly reprovar: boolean
  readonly liberar: boolean
}

export interface SituacaoDaDecisao {
  /** O resultado da página escolhido pelo auditor (ou nenhum). */
  readonly pagina: ResultadoPagina | null
  readonly obrigatoria: boolean
  /** Sinal interno `conta_sinalizada`: só reprovar ou adiar. */
  readonly contaSinalizada: boolean
  /** A foto já carregou nesta reserva (o banco exige: `foto_nao_vista`). */
  readonly fotoVista: boolean
  readonly reservaValendo: boolean
}

export function decisoesPermitidas(s: SituacaoDaDecisao): Permitidas {
  if (!s.reservaValendo) return { aprovar: false, corrigir: false, reprovar: false, liberar: false }
  const comFoto = s.fotoVista
  // `diverge` sempre impede aprovar; `nao_consegui` só libera (adia 60 min); sem resultado, obrigatória não aprova.
  const aprovavel = comFoto && !s.contaSinalizada && (s.pagina === 'confere' || (s.pagina === null && !s.obrigatoria))
  return {
    aprovar: aprovavel,
    corrigir: aprovavel,
    reprovar: comFoto && s.pagina !== 'nao_consegui',
    // Liberar não exige a foto (o banco não confere), mas com `diverge` a tela só oferece reprovar.
    liberar: s.pagina !== 'diverge',
  }
}

/** O `pagina` que vai junto de cada decisão: só o par que o serviço aceita (§4.5), senão nada. */
export function paginaDaDecisao(
  decisao: Decisao,
  pagina: ResultadoPagina | null,
): 'confere' | 'diverge' | 'nao_consegui' | undefined {
  if ((decisao === 'aprovar' || decisao === 'corrigir') && pagina === 'confere') return 'confere'
  if (decisao === 'reprovar' && pagina === 'diverge') return 'diverge'
  if (decisao === 'liberar' && pagina === 'nao_consegui') return 'nao_consegui'
  return undefined
}

export interface SituacaoDoPedido {
  readonly id: number
  readonly decisao: Decisao
  /** O que a pessoa marcou na página oficial (vai só o par que combina com a decisão). */
  readonly pagina: ResultadoPagina | null
  /** Os itens com a quantidade aprovada (vão só na correção). */
  readonly itens: Correcao['itens']
  /** S-24: o motivo interno da recusa (vai só na recusa; o genérico que o participante vê é o banco que escolhe). */
  readonly motivo?: MotivoInterno
}

export interface PedidoDaDecisao {
  readonly id: number
  readonly decisao: Decisao
  readonly pagina?: 'confere' | 'diverge' | 'nao_consegui'
  readonly itens?: Correcao['itens']
  readonly motivo?: MotivoInterno
}

/** O pedido de uma decisão para a Server Action: só os campos daquela decisão (o Zod do serviço confere de novo). */
export function pedidoDaDecisao(s: SituacaoDoPedido): PedidoDaDecisao {
  const pagina = paginaDaDecisao(s.decisao, s.pagina)
  return {
    id: s.id,
    decisao: s.decisao,
    ...(pagina === undefined ? {} : { pagina }),
    ...(s.decisao === 'corrigir' ? { itens: s.itens } : {}),
    ...(s.decisao === 'reprovar' && s.motivo !== undefined ? { motivo: s.motivo } : {}),
  }
}

// ── Correção só para menos (M10) ──────────────────────────────────────────────────────────────────────────────────
export interface ItemDeclarado {
  readonly sku: string
  readonly qtd: number
  readonly pontos_unit: number
}

export interface Correcao {
  /** Itens com a quantidade aprovada (todos os do cupom, como o serviço pede). */
  readonly itens: readonly { readonly sku: string; readonly qtd_aprovada: number }[]
  readonly total: number
  /** Pelo menos um item diminuiu. */
  readonly diminuiu: boolean
  /** Algum valor fora de 0..qtd (a tela não deixa, mas confere). */
  readonly invalida: boolean
}

export function calcularCorrecao(
  declarados: readonly ItemDeclarado[],
  aprovadas: Readonly<Record<string, number>>,
): Correcao {
  let total = 0
  let diminuiu = false
  let invalida = false
  const itens = declarados.map((item) => {
    const valor = aprovadas[item.sku] ?? item.qtd
    if (!Number.isInteger(valor) || valor < 0 || valor > item.qtd) invalida = true
    const qtd = Math.min(item.qtd, Math.max(0, Math.trunc(valor)))
    if (qtd < item.qtd) diminuiu = true
    total += qtd * item.pontos_unit
    return { sku: item.sku, qtd_aprovada: qtd }
  })
  return { itens, total, diminuiu, invalida }
}

/** "Aprovar com correção" só com algo diminuído, nada inválido e total acima de zero (zero = reprovar). */
export function correcaoEnviavel(c: Correcao): boolean {
  return c.diminuiu && !c.invalida && c.total > 0
}

// ── Motivo pré-escolhido na reprovação (M11) ──────────────────────────────────────────────────────────────────────
export interface MotivoDeReprovacao {
  readonly id: number
  readonly permite_reenvio: boolean
  readonly sinaliza_conta: boolean
}

/** Risco alto: o primeiro motivo que sinaliza a conta; senão, o primeiro que permite reenvio; senão, o primeiro. */
export function motivoSugerido(motivos: readonly MotivoDeReprovacao[], risco: number): number | null {
  const preferido =
    nivelRisco(risco) === 'alto' ? motivos.find((m) => m.sinaliza_conta) : motivos.find((m) => m.permite_reenvio)
  return (preferido ?? motivos[0])?.id ?? null
}

// ── Dia da compra (a chave só traz o mês) ─────────────────────────────────────────────────────────────────────────
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/
const MES = /^(\d{2})\/(\d{4})$/

function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate()
}

function emDiaBr(dia: number, mes: number, ano: number): string {
  return `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${String(ano)}`
}

/**
 * Quando o mês da nota (`MM/AAAA`) é o do começo ou o do fim do período e o período não cobre o mês inteiro, a chave
 * não basta: o auditor precisa ler o dia na foto. Devolve os dias **fora** do período naquele mês (para o aviso; o mês
 * inteiro se ele todo está fora), ou `null` quando o mês todo vale (ou quando as datas não vêm no formato esperado).
 */
export function diasForaDoPeriodo(
  emissao: string,
  inicio: string,
  fim: string,
): { readonly de: string; readonly ate: string } | null {
  const e = MES.exec(emissao)
  const i = DIA.exec(inicio)
  const f = DIA.exec(fim)
  if (e === null || i === null || f === null) return null
  const mes = Number(e[1])
  const ano = Number(e[2])
  const [anoI, mesI, diaI] = [Number(i[1]), Number(i[2]), Number(i[3])]
  const [anoF, mesF, diaF] = [Number(f[1]), Number(f[2]), Number(f[3])]
  const ultimo = ultimoDiaDoMes(ano, mes)
  // Mês inteiro fora do período (nota antiga, enviada antes das regras atuais): o mês todo.
  const mesDaNota = ano * 12 + mes
  if (mesDaNota < anoI * 12 + mesI || mesDaNota > anoF * 12 + mesF) {
    return { de: emDiaBr(1, mes, ano), ate: emDiaBr(ultimo, mes, ano) }
  }
  if (ano === anoI && mes === mesI && diaI > 1) {
    return { de: emDiaBr(1, mes, ano), ate: emDiaBr(diaI - 1, mes, ano) }
  }
  if (ano === anoF && mes === mesF && diaF < ultimo) {
    return { de: emDiaBr(diaF + 1, mes, ano), ate: emDiaBr(ultimo, mes, ano) }
  }
  return null
}

/** `AAAA-MM-DD` → `DD/MM/AAAA` (vazio fora do formato). */
export function diaBr(dia: string): string {
  const d = DIA.exec(dia)
  return d === null ? '' : `${d[3] ?? ''}/${d[2] ?? ''}/${d[1] ?? ''}`
}

// ── Chave ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A chave em grupos de 4 (só para ler; o "Copiar chave" copia sem espaços). */
export function chaveEmGrupos(chave: string): string {
  return chave.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ')
}

/** Só `https://` vira link (guia do front §4.1: URL do servidor, conferida). */
export function linkSeguro(url: string | null): string | null {
  if (url === null) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}
