/**
 * Máscaras dos campos do site (guia do front §6.1 e §A.1): a tela mostra a máscara, a ação envia só os dígitos (ou a
 * data em `AAAA-MM-DD`). Funções puras, servem ao cliente e ao servidor. Nenhuma limita o tamanho **antes** de tirar o
 * que não é número: um código colado com espaço ou traço não perde dígito (análise do front, S-13).
 */

/** Só os dígitos do texto. */
export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, '')
}

/** `000.000.000-00`, parcial enquanto a pessoa digita. */
export function mascararCpf(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 11)
  if (d.length <= 3) return d
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

/** `dd/mm/aaaa`, parcial enquanto a pessoa digita. */
export function mascararData(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
}

/** `(00) 00000-0000`, parcial enquanto a pessoa digita. */
export function mascararCelular(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 11)
  if (d.length === 0) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

/** Código de 10 dígitos do e-mail: tira o que não é número (inclusive de um código colado) e corta em 10. */
export function normalizarCodigo(valor: string): string {
  return somenteDigitos(valor).slice(0, 10)
}
