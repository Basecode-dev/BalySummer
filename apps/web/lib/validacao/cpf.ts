/**
 * CPF pelos dígitos verificadores (guia do front §A.1), igual a `packages/core/src/cripto/cpf.ts`: aceita com ou sem
 * máscara e recusa os de dígitos todos iguais. Só pré-validação de tela: quem decide é o servidor.
 */

const COM_OU_SEM_MASCARA = /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/

function digitoVerificador(digitos: string): number {
  let soma = 0
  for (let i = 0; i < digitos.length; i++) soma += (digitos.charCodeAt(i) - 48) * (digitos.length + 1 - i)
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

export function cpfValido(valor: string): boolean {
  const texto = valor.trim()
  if (!COM_OU_SEM_MASCARA.test(texto)) return false
  const cpf = texto.replace(/\D/g, '')
  if (/^(\d)\1{10}$/.test(cpf)) return false
  const base = cpf.slice(0, 9)
  const primeiro = digitoVerificador(base)
  const segundo = digitoVerificador(`${base}${String(primeiro)}`)
  return cpf.slice(9) === `${String(primeiro)}${String(segundo)}`
}
