import { diaMes, diaMesAno } from '@/components/app/datas'

/**
 * O prazo dos pedidos LGPD na tela, no dia de São Paulo (S-10). O núcleo manda o prazo como o **fim do dia** em São
 * Paulo (ISO UTC, `2026-11-28T02:59:59.000Z` = 27/11 23:59:59 em São Paulo). Antes ele vinha como o dia sem hora
 * (`2026-11-27`), que o `Date` lê como meia-noite UTC, ainda 26/11 em São Paulo: a tela mostrava um dia antes. Um dia
 * sem hora que ainda chegue é mostrado como está, sem passar pelo `Date`. Puro.
 */
const SO_O_DIA = /^(\d{4})-(\d{2})-(\d{2})$/

/** "27/11/2026". */
export function dataDoPrazo(prazo: string): string {
  const m = SO_O_DIA.exec(prazo)
  return m === null ? diaMesAno(prazo) : `${m[3] ?? ''}/${m[2] ?? ''}/${m[1] ?? ''}`
}

/** "27/11". */
export function diaMesDoPrazo(prazo: string): string {
  const m = SO_O_DIA.exec(prazo)
  return m === null ? diaMes(prazo) : `${m[3] ?? ''}/${m[2] ?? ''}`
}
