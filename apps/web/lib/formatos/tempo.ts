/** Espera em texto curto ("45 s", "3 min", "14 min 30 s"), para o bloqueio do entrar e os limites. */
export function formatarEspera(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos))
  if (s < 60) return `${String(s)} s`
  const minutos = Math.floor(s / 60)
  const resto = s % 60
  return resto === 0 ? `${String(minutos)} min` : `${String(minutos)} min ${String(resto)} s`
}

/** Instante (ms) de um texto ISO 8601, ou `null` se não for uma data. */
export function instanteDe(iso: string | null | undefined): number | null {
  if (iso === null || iso === undefined) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}
