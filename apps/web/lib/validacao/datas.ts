/**
 * Datas do cadastro, no fuso de São Paulo (guia do front §A.1). Espelham `hojeEmSaoPaulo` e `nascidoAte` de
 * `packages/core/src/conta/esquemas.ts`: a tela pré-valida igual ao servidor, que confere tudo de novo (e o banco
 * confere a idade outra vez).
 */

const dois = (n: number) => String(n).padStart(2, '0')

/** "Hoje" em São Paulo, `AAAA-MM-DD`. */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora)
  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${parte('year')}-${parte('month')}-${parte('day')}`
}

/** `AAAA-MM-DD` que existe no calendário. */
export function diaValido(dia: string): boolean {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  if (partes === null) return false
  const [ano, mes, d] = [Number(partes[1]), Number(partes[2]), Number(partes[3])]
  const data = new Date(Date.UTC(ano, mes - 1, d))
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === d
}

/** `dd/mm/aaaa` → `AAAA-MM-DD`, ou `null` se o texto não tem o formato ou a data não existe. */
export function dataBrParaDia(valor: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor.trim())
  if (m === null) return null
  const dia = `${m[3] ?? ''}-${m[2] ?? ''}-${m[1] ?? ''}`
  return diaValido(dia) ? dia : null
}

/**
 * Último dia de nascimento de quem já tem `idade` anos `hoje`. Como no servidor (e no `interval` do Postgres): quem
 * nasceu em 29/02 completa a idade em 28/02 nos anos sem 29.
 */
export function nascidoAte(idade: number, hoje: string = hojeEmSaoPaulo()): string {
  const [ano = 0, mes = 1, dia = 1] = hoje.split('-').map(Number)
  const alvo = ano - idade
  const ultimoDiaDoMes = new Date(Date.UTC(alvo, mes, 0)).getUTCDate()
  return `${String(alvo).padStart(4, '0')}-${dois(mes)}-${dois(Math.min(dia, ultimoDiaDoMes))}`
}
