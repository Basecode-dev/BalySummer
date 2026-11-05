/**
 * Datas no formato do front do colega ("hoje", "ontem", "20/10", "há 2 h", "hoje 09:02"), sempre no fuso de São Paulo
 * (a campanha é nacional, mas as datas do regulamento são de Brasília). Puro: serve ao servidor, ao cliente e aos testes.
 */

const FUSO = 'America/Sao_Paulo'

const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' })
const DIA_MES = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' })
const DIA_MES_ANO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const HORA = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })

function valida(iso: string): Date | null {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Dias de calendário (em São Paulo) entre `agora` e `iso`: 0 = hoje, 1 = ontem. */
function diasAtras(d: Date, agora: Date): number {
  const a = Date.parse(DIA.format(agora))
  const b = Date.parse(DIA.format(d))
  return Math.round((a - b) / 86_400_000)
}

/** "hoje", "ontem" ou "20/10" (atividade recente, histórico). */
export function diaRelativo(iso: string, agora: Date = new Date()): string {
  const d = valida(iso)
  if (d === null) return ''
  const dias = diasAtras(d, agora)
  if (dias === 0) return 'hoje'
  if (dias === 1) return 'ontem'
  return DIA_MES.format(d)
}

/** "há 5 min", "há 2 h", "ontem", "há 3 dias" ou "20/10" (avisos do sino). */
export function tempoRelativo(iso: string, agora: Date = new Date()): string {
  const d = valida(iso)
  if (d === null) return ''
  const minutos = Math.max(0, Math.floor((agora.getTime() - d.getTime()) / 60_000))
  if (minutos < 60) return `há ${String(Math.max(1, minutos))} min`
  if (minutos < 24 * 60 && diasAtras(d, agora) === 0) return `há ${String(Math.floor(minutos / 60))} h`
  const dias = diasAtras(d, agora)
  if (dias <= 1) return 'ontem'
  if (dias < 7) return `há ${String(dias)} dias`
  return DIA_MES.format(d)
}

/** "20/10". */
export function diaMes(iso: string): string {
  const d = valida(iso)
  return d === null ? '' : DIA_MES.format(d)
}

/** "18/01/2027". */
export function diaMesAno(iso: string): string {
  const d = valida(iso)
  return d === null ? '' : DIA_MES_ANO.format(d)
}

/** "14:32". */
export function hora(iso: string): string {
  const d = valida(iso)
  return d === null ? '' : HORA.format(d)
}

/** "24/10 09:12" (tabelas do painel). */
export function diaMesHora(iso: string): string {
  const d = valida(iso)
  return d === null ? '' : `${DIA_MES.format(d)} ${HORA.format(d)}`
}

/** "hoje 09:02", "ontem" ou "20/10" (último acesso da equipe). */
export function acessoRelativo(iso: string, agora: Date = new Date()): string {
  const d = valida(iso)
  if (d === null) return ''
  const dias = diasAtras(d, agora)
  if (dias === 0) return `hoje ${HORA.format(d)}`
  if (dias === 1) return 'ontem'
  return DIA_MES.format(d)
}

/** Um dia `AAAA-MM-DD` (sem fuso) como "05/11/2026". */
export function dataDoDia(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  return m === null ? dia : `${m[3] ?? ''}/${m[2] ?? ''}/${m[1] ?? ''}`
}
