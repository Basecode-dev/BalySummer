/** Segundos em `m:ss`, como a contagem do bloqueio no mockup do colega ("Tente de novo em 14:32"). */
export function relogio(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos))
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`
}
