import type { Cripto } from './index.ts'

/**
 * O celular do participante (cadastro, confirmação do resgate e as leituras da equipe). A cifra usa a AAD do perfil
 * (`profiles.telefone_enc:<user_id>`), também na cópia do pedido de resgate (resgate_celular, 10/11): o banco copia a
 * cifra sem decifrar, e ela não abre com a AAD de outra conta.
 */
export function aadDoCelular(userId: string): string {
  return `profiles.telefone_enc:${userId}`
}

/** 11 dígitos → `(11) 98765-4321`, completo (só para a equipe); `null` fora do formato. */
export function formatarCelular(celular: string): string | null {
  const d = celular.replace(/\D/g, '')
  return /^\d{11}$/.test(d) ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : null
}

export type CelularDecifrado =
  | { readonly ok: true; readonly celular: string }
  | { readonly ok: false; readonly motivo: 'telefone_enc_nao_abre' | 'telefone_fora_do_formato' }

/** Decifra e formata; cifra que não abre (AAD de outra linha, corrompida) ou texto fora do formato voltam o motivo. */
export function decifrarCelular(cripto: Cripto, userId: string, cifra: string): CelularDecifrado {
  let texto: string
  try {
    texto = cripto.decifrar(cifra, aadDoCelular(userId))
  } catch {
    return { ok: false, motivo: 'telefone_enc_nao_abre' }
  }
  const celular = formatarCelular(texto)
  return celular === null ? { ok: false, motivo: 'telefone_fora_do_formato' } : { ok: true, celular }
}
