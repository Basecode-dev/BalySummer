import { hojeEmSaoPaulo } from './esquemas.ts'

/**
 * Prazos dos pedidos LGPD (S-01, S-10): o pedido é atendido até o fim do 15º dia depois da abertura, no dia de São
 * Paulo (o Brasil não tem horário de verão desde 2019: -03:00 fixo). Puros: o `conta.perfil`, o `conta.lgpdPedidos` e
 * o `admin.lgpdListar` mostram o mesmo prazo.
 */

export const PRAZO_LGPD_DIAS = 15

/** Na lista da gestão, o pedido pendente com prazo em até 3 dias fica em destaque (S-10, decisão 4). */
export const DIAS_PARA_DESTACAR_O_PRAZO = 3

/** Fim do dia `AAAA-MM-DD` em São Paulo, em ISO UTC: o prazo vale "até" esse dia. */
export function fimDoDiaEmSaoPaulo(dia: string): string {
  return new Date(`${dia}T23:59:59.000-03:00`).toISOString()
}

/** O dia (`AAAA-MM-DD`) de um instante em São Paulo. */
export function diaEmSaoPaulo(ts: string): string {
  return new Date(Date.parse(ts) - 3 * 3600_000).toISOString().slice(0, 10)
}

export function somarDias(dia: string, dias: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
}

/** O prazo de um pedido aberto em `at`, como o banco calcula (`(at at time zone 'America/Sao_Paulo')::date + 15`). */
export function prazoDoPedidoLgpd(at: string): string {
  return fimDoDiaEmSaoPaulo(somarDias(diaEmSaoPaulo(at), PRAZO_LGPD_DIAS))
}

export type SituacaoDoPrazo = 'em_dia' | 'vencendo' | 'vencido'

/**
 * Situação do prazo de um pedido **pendente** pelo dia do prazo (`AAAA-MM-DD`), como os totais do banco: vencido antes
 * de hoje; vencendo de hoje até 3 dias.
 */
export function situacaoDoPrazo(prazoDia: string, hoje: string = hojeEmSaoPaulo()): SituacaoDoPrazo {
  if (prazoDia < hoje) return 'vencido'
  return prazoDia <= somarDias(hoje, DIAS_PARA_DESTACAR_O_PRAZO) ? 'vencendo' : 'em_dia'
}
