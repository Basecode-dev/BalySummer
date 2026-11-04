/**
 * Datas do painel sempre no fuso de São Paulo (guia do front §6.1: o servidor roda em UTC; sem fuso explícito há erro
 * de dia e de hidratação). Módulo puro, serve ao servidor e ao cliente.
 */
const FUSO = 'America/Sao_Paulo'

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const DATA = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' })
const HORA = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
const NUMERO = new Intl.NumberFormat('pt-BR')
const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function emData(ts: string): Date | null {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? null : d
}

/** `04/11/2026 15:42` (vazio se o texto não for data). */
export function dataHora(ts: string): string {
  const d = emData(ts)
  return d === null ? '' : DATA_HORA.format(d)
}

/** `04/11/2026`. */
export function data(ts: string): string {
  const d = emData(ts)
  return d === null ? '' : DATA.format(d)
}

/** `15:42`. */
export function hora(ts: string): string {
  const d = emData(ts)
  return d === null ? '' : HORA.format(d)
}

export function numero(valor: number): string {
  return NUMERO.format(valor)
}

export function reais(valor: number): string {
  return REAIS.format(valor)
}

/** "há 3 min", "há 2 h", "há 4 dias" (para o "mais antigo" da fila). */
export function haQuanto(ts: string, agoraMs: number): string {
  const d = emData(ts)
  if (d === null) return ''
  const minutos = Math.max(0, Math.floor((agoraMs - d.getTime()) / 60_000))
  if (minutos < 1) return 'agora'
  if (minutos < 60) return `há ${String(minutos)} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 48) return `há ${String(horas)} h`
  return `há ${String(Math.floor(horas / 24))} dias`
}

/** Segundos que faltam até `ts` (0 se já passou ou se não é data). */
export function segundosAte(ts: string, agoraMs: number): number {
  const d = emData(ts)
  if (d === null) return 0
  return Math.max(0, Math.ceil((d.getTime() - agoraMs) / 1000))
}

/** `4:07` (minutos e segundos), para o relógio da reserva; `1:02:05` passando de uma hora. */
export function relogio(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${ss}` : `${String(m)}:${ss}`
}
