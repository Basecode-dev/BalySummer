import { createHmac } from 'node:crypto'
import { cpfValido, normalizarCpf } from './cpf.ts'

export function hmacSha256Hex(chave: Buffer, dados: string): string {
  return createHmac('sha256', chave).update(dados, 'utf8').digest('hex')
}

/** `CPF_HMAC_PEPPER`: 32 bytes em base64. */
export function lerPepper(base64: string): Buffer {
  const pepper = Buffer.from(base64, 'base64')
  if (pepper.length !== 32 || pepper.toString('base64') !== base64) throw new Error('pepper_invalido')
  return pepper
}

/**
 * HMAC do CPF (só dígitos) com o pepper: unicidade e busca sem guardar o CPF (hash sem chave não protege CPF, que
 * tem só 10⁹ combinações). Sai em 64 hex, o formato do CHECK de `profiles.cpf_hash`. Lança `cpf_invalido`.
 */
export function hmacCpf(pepper: Buffer, cpf: string): string {
  const digitos = normalizarCpf(cpf)
  if (digitos === null || !cpfValido(digitos)) throw new Error('cpf_invalido')
  return hmacSha256Hex(pepper, digitos)
}

/**
 * S-27: HMAC do celular (11 dígitos: DDD, 9 e o número) com o mesmo pepper do CPF, no domínio `celular:` (o mesmo
 * número nunca dá o hash de um CPF). Para a busca da planilha (`profiles.telefone_hash`). Lança `celular_invalido`.
 */
export function hmacCelular(pepper: Buffer, celular: string): string {
  if (!/^[1-9]{2}9\d{8}$/.test(celular)) throw new Error('celular_invalido')
  return hmacSha256Hex(pepper, `celular:${celular}`)
}
