/**
 * Datas e números da área do participante, sempre no fuso de São Paulo (contrato §1.1). Puro. Quando a frente site
 * publicar `lib/formatos/`, estas funções podem passar a usar as de lá.
 */

const DATA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const NUMERO = new Intl.NumberFormat('pt-BR')

function valida(ts: string): Date | null {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? null : d
}

/** `2026-11-10T13:00:00Z` → `10/11/2026` (São Paulo); texto inválido → vazio. */
export function formatarData(ts: string): string {
  const d = valida(ts)
  return d === null ? '' : DATA.format(d)
}

/** `2026-11-10T13:00:00Z` → `10/11/2026, 10:00` (São Paulo). */
export function formatarDataHora(ts: string): string {
  const d = valida(ts)
  return d === null ? '' : DATA_HORA.format(d)
}

/** `AAAA-MM-DD` → `DD/MM/AAAA`, sem fuso (data de nascimento, dia da campanha). */
export function formatarDia(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  return m === null ? '' : `${m[3] ?? ''}/${m[2] ?? ''}/${m[1] ?? ''}`
}

export function formatarNumero(n: number): string {
  return NUMERO.format(n)
}

/** Singular ou plural pelo número: `contagem(1, '1 item', '{n} itens')` (o `{n}` é trocado pelo número). */
export function contagem(n: number, um: string, varios: string): string {
  return n === 1 ? um : varios.replace('{n}', formatarNumero(n))
}

/** O motivo da equipe com o ponto final certo (sem ".." quando o texto já termina em pontuação). */
export function comPontoFinal(texto: string): string {
  const t = texto.trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}
