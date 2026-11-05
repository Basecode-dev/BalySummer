/**
 * Datas da campanha nos lugares em que o front do colega marca "Valor vem do serviço regras" (dúvidas e rodapé):
 * `compras_inicio` e `compras_fim` (dia, `AAAA-MM-DD`) e `cadastro_fim` (instante em UTC, mostrado no dia de São
 * Paulo). Puro, para testar.
 */
export interface DatasDaCampanha {
  readonly inicio: string
  readonly fim: string
  readonly cadastroFim: string
}

/** `2026-11-05` → `05/11/2026`; fora do formato, `null`. */
export function formatarDia(dia: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  return m === null ? null : `${m[3] ?? ''}/${m[2] ?? ''}/${m[1] ?? ''}`
}

const DIA_EM_SAO_PAULO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** Instante ISO → dia em São Paulo (`2027-03-01T02:59:00Z` → `28/02/2027`); inválido, `null`. */
export function diaEmSaoPaulo(instante: string): string | null {
  const ms = Date.parse(instante)
  return Number.isFinite(ms) ? DIA_EM_SAO_PAULO.format(ms) : null
}

export function montarDatas(
  regras: { readonly compras_inicio: string; readonly compras_fim: string; readonly cadastro_fim: string } | null,
  reserva: DatasDaCampanha,
): DatasDaCampanha {
  if (regras === null) return reserva
  return {
    inicio: formatarDia(regras.compras_inicio) ?? reserva.inicio,
    fim: formatarDia(regras.compras_fim) ?? reserva.fim,
    cadastroFim: diaEmSaoPaulo(regras.cadastro_fim) ?? reserva.cadastroFim,
  }
}
