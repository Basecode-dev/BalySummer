const dois = (n: number) => String(n).padStart(2, '0')

/**
 * Segundos em `m:ss`, como a contagem do bloqueio no mockup do colega ("Tente de novo em 14:32"); com 1 hora ou mais,
 * `h:mm:ss` (S-30: a espera do limite do dia). Arredonda para cima: nunca mostra 0:00 antes da hora.
 */
export function relogio(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos))
  if (s < 3600) return `${String(Math.floor(s / 60))}:${dois(s % 60)}`
  return `${String(Math.floor(s / 3600))}:${dois(Math.floor((s % 3600) / 60))}:${dois(s % 60)}`
}
