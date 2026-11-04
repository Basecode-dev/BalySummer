import { lerQr, normalizarChave, REGEX_CHAVE } from '@baly/core/nfce'
import type { ErroQr } from '@baly/core/nfce'

/**
 * A chave a partir do que o leitor do aparelho leu (contrato K1). **O texto lido nunca sai do aparelho**: nem para o
 * servidor, nem para uma Server Action, nem para a tela ou o registro (pode ser forjado e pode trazer o CPF do
 * consumidor). Só a chave extraída segue para o `checarChave`.
 */

export type ChaveLida = { readonly ok: true; readonly chave: string } | { readonly ok: false; readonly erro: ErroQr }

/** QR da NFC-e (v1, v2 e v3, pelo `lerQr` do core): homologação → `qr_homologacao`; outro texto → `qr_nao_reconhecido`. */
export function chaveDoQr(texto: string): ChaveLida {
  const lida = lerQr(texto)
  return lida.ok ? { ok: true, chave: lida.chave } : { ok: false, erro: lida.erro }
}

/**
 * Código de barras do DANFE (NF-e, CODE-128): o conteúdo é a própria chave de 44 caracteres (com letras nas posições
 * 7 a 18 quando o CNPJ é alfanumérico). Aceita só a chave de modelo 55 (a NFC-e se lê pelo QR); qualquer outra coisa
 * → `null` (a tela pede outra foto ou a chave digitada).
 */
export function chaveDoCodigoDeBarras(texto: string): string | null {
  if (texto.length > 100) return null
  const chave = normalizarChave(texto)
  if (!REGEX_CHAVE.test(chave) || chave.slice(20, 22) !== '55') return null
  return chave
}
