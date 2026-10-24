/**
 * Validação do CPF pelos dígitos verificadores. Puro (sem `node:crypto`): pode ir para a tela pré-validar. Na
 * semana, só CPFs sintéticos (`completarCpf` gera o DV de uma base de 9 dígitos).
 */

const COM_OU_SEM_MASCARA = /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/

/** Só os 11 dígitos, ou `null` se o formato não for `000.000.000-00` nem `00000000000`. */
export function normalizarCpf(valor: string): string | null {
  const texto = valor.trim()
  return COM_OU_SEM_MASCARA.test(texto) ? texto.replace(/\D/g, '') : null
}

function digitoVerificador(digitos: string): number {
  let soma = 0
  for (let i = 0; i < digitos.length; i++) soma += (digitos.charCodeAt(i) - 48) * (digitos.length + 1 - i)
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/** Os dois dígitos verificadores de uma base de 9 dígitos. */
export function digitosVerificadoresCpf(base: string): string {
  if (!/^\d{9}$/.test(base)) throw new Error('base_invalida')
  const primeiro = digitoVerificador(base)
  return `${primeiro}${digitoVerificador(`${base}${primeiro}`)}`
}

export function completarCpf(base: string): string {
  return `${base}${digitosVerificadoresCpf(base)}`
}

/** DV correto e sem dígitos todos iguais (`111.111.111-11` passa no DV, mas não existe). */
export function cpfValido(valor: string): boolean {
  const cpf = normalizarCpf(valor)
  if (cpf === null || /^(\d)\1{10}$/.test(cpf)) return false
  return cpf.slice(9) === digitosVerificadoresCpf(cpf.slice(0, 9))
}
