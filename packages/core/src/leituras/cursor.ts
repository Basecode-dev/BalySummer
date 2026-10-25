import { paraTs } from '../cupom/sql.ts'

/**
 * Cursor das listas (CONTRATO-TELAS §1.2; S-05): a posição `{em, id}` do último item da página, em base64url. Opaco
 * para a tela, montado e conferido aqui. `em` é a data **como o banco a devolveu** (com os microssegundos): a página
 * seguinte é `(created_at, id) < (em, id)`, e uma data truncada em milissegundos pularia ou repetiria linhas.
 *
 * Forjar o cursor não abre nada: as funções só leem as linhas do próprio participante (`p_user_id` da sessão). Mesmo
 * assim, qualquer coisa fora da forma canônica é recusada (`entrada_invalida`).
 */
export interface PosicaoDoCursor {
  readonly em: string
  readonly id: number
}

const BASE64URL = /^[A-Za-z0-9_-]{1,200}$/

// base64url com as APIs da web (btoa/atob, TextEncoder): os esquemas também rodam no navegador, sem `Buffer`.
function paraBase64url(texto: string): string {
  const binario = Array.from(new TextEncoder().encode(texto), (byte) => String.fromCharCode(byte)).join('')
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function deBase64url(cursor: string): string {
  const base64 = cursor.replace(/-/g, '+').replace(/_/g, '/')
  const binario = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)))
}

export function codificarCursor({ em, id }: PosicaoDoCursor): string {
  return paraBase64url(JSON.stringify({ em, id }))
}

export function decodificarCursor(cursor: string): PosicaoDoCursor | null {
  if (!BASE64URL.test(cursor)) return null
  let bruto: unknown
  try {
    bruto = JSON.parse(deBase64url(cursor))
  } catch {
    return null
  }
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return null
  const { em, id } = bruto as Record<string, unknown>
  if (typeof em !== 'string' || em.length > 40 || paraTs(em) === null) return null
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return null
  const posicao = { em, id }
  // Só a forma que este módulo produz (sem campo a mais, sem espaços, na mesma ordem).
  return codificarCursor(posicao) === cursor ? posicao : null
}
