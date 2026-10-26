/**
 * CPF sintético para as personas de teste: 9 dígitos sorteados e os 2 dígitos verificadores calculados (módulo 11).
 * Nunca é um CPF real escolhido, e nunca sai inteiro da CLI: a saída usa `mascararCpf`, no formato do contrato das
 * telas (`***.456.789-**`).
 */
import { randomInt } from 'node:crypto'

/** Sorteio de 0 a `limite - 1`. Injetável nos testes. */
export type Sorteio = (limite: number) => number

function digitoVerificador(digitos: readonly number[]): number {
  const pesoInicial = digitos.length + 1
  const soma = digitos.reduce((total, digito, i) => total + digito * (pesoInicial - i), 0)
  const resto = (soma * 10) % 11
  return resto === 10 ? 0 : resto
}

/** Os 2 dígitos verificadores de uma base de 9 dígitos. */
export function dvsDoCpf(base: string): string {
  if (!/^\d{9}$/.test(base)) throw new Error('a base do CPF precisa ter 9 dígitos')
  const digitos = Array.from({ length: 9 }, (_, i) => Number(base.charAt(i)))
  const primeiro = digitoVerificador(digitos)
  const segundo = digitoVerificador([...digitos, primeiro])
  return `${String(primeiro)}${String(segundo)}`
}

/** 11 dígitos, não todos iguais (000.000.000-00 passa no módulo 11, mas é inválido) e com os verificadores certos. */
export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false
  return dvsDoCpf(cpf.slice(0, 9)) === cpf.slice(9)
}

/** CPF novo, só dígitos, com os verificadores certos. Só sorteia de novo a base de dígitos todos iguais. */
export function gerarCpf(sortear: Sorteio = randomInt): string {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    const base = Array.from({ length: 9 }, () => String(sortear(10))).join('')
    const cpf = base + dvsDoCpf(base)
    if (cpfValido(cpf)) return cpf
  }
  throw new Error('não foi possível sortear um CPF válido')
}

/** Máscara do contrato das telas: só os dígitos do meio aparecem. */
export function mascararCpf(cpf: string): string {
  const digitos = cpf.replace(/\D/g, '')
  if (digitos.length !== 11) return '***.***.***-**'
  return `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
}

/**
 * CPF completo num texto (com ou sem pontuação), para conferir que nenhuma saída o traz. Só conta o candidato isolado
 * (sem letra nem dígito colado: o fim de um UUID não é CPF) e com os verificadores certos (os CPFs sintéticos têm).
 */
export function contemCpf(texto: string): boolean {
  const candidatos = texto.matchAll(/(?<![0-9A-Za-z])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![0-9A-Za-z])/g)
  return [...candidatos].some(([candidato]) => cpfValido(candidato.replace(/\D/g, '')))
}
