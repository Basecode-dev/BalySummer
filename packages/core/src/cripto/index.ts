import type { EnvApi } from '../config/env.ts'
import { cifrar, decifrar, lerChaveiro } from './aes.ts'
import { hmacCelular, hmacCpf, lerPepper } from './hmac.ts'

/**
 * Criptografia dos dados pessoais (frente A): só no servidor. CPF, celular e endereço cifrados com AAD; CPF buscado
 * por HMAC. A validação do CPF e as máscaras são puras e podem ir à tela (`cpf.ts`, `mascaras.ts`).
 */
export { abrirAesGcm, cifrar, decifrar, ErroDeCifra, lerChaveiro, selarAesGcm } from './aes.ts'
export type { Chaveiro, MotivoErroDeCifra } from './aes.ts'
export { hmacCelular, hmacCpf, hmacSha256Hex, lerPepper } from './hmac.ts'
export { completarCpf, cpfValido, digitosVerificadoresCpf, normalizarCpf } from './cpf.ts'
export { iniciais, mascararCelular, mascararCpf, mascararEmail, nomeAbreviado, primeiroNome } from './mascaras.ts'
export { criarSinais } from './sinais.ts'
export type { Sinais } from './sinais.ts'

export interface Cripto {
  /** `aad` = `tabela.coluna:id` da linha onde a cifra vai morar. */
  cifrar(texto: string, aad: string): string
  decifrar(valor: string, aad: string): string
  /** 64 hex, para `cpf_hash` e `staff_impedidos`. */
  hmacCpf(cpf: string): string
  /** S-27: 64 hex, para `profiles.telefone_hash` (a busca da planilha pelo celular). Só os 11 dígitos. */
  hmacCelular(celular: string): string
}

/** Lê as chaves uma vez (falha já aqui se estiverem erradas) e devolve as operações prontas. */
export function criarCripto(env: Pick<EnvApi, 'APP_ENCRYPTION_KEY' | 'CPF_HMAC_PEPPER'>): Cripto {
  const chaveiro = lerChaveiro(env.APP_ENCRYPTION_KEY)
  const pepper = lerPepper(env.CPF_HMAC_PEPPER)
  return {
    cifrar: (texto, aad) => cifrar(chaveiro, texto, aad),
    decifrar: (valor, aad) => decifrar(chaveiro, valor, aad),
    hmacCpf: (cpf) => hmacCpf(pepper, cpf),
    hmacCelular: (celular) => hmacCelular(pepper, celular),
  }
}
