import { normalizarCpf } from './cpf.ts'

/** Máscaras do protótipo, aplicadas no servidor para o participante e para a equipe (contrato §1.3, marca **M**). */

export function mascararCpf(cpf: string): string {
  const digitos = normalizarCpf(cpf)
  return digitos === null ? '***.***.***-**' : `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
}

export function mascararCelular(celular: string): string {
  const digitos = celular.replace(/\D/g, '')
  if (!/^\d{11}$/.test(digitos)) return '(**) *****-****'
  return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 3)}****-${digitos.slice(7)}`
}

/** Primeiro nome + inicial do último sobrenome, como o `meName` do protótipo (L858): "Carlos M.". */
export function nomeAbreviado(nome: string): string {
  const partes = nome
    .trim()
    .split(/\s+/)
    .filter((parte) => parte !== '')
  const primeiro = partes[0]
  const ultimo = partes.length > 1 ? partes.at(-1) : undefined
  if (primeiro === undefined) return ''
  return ultimo === undefined ? primeiro : `${primeiro} ${ultimo.charAt(0).toLocaleUpperCase('pt-BR')}.`
}
