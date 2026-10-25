import { z } from 'zod'
import type { Cripto } from '../cripto/index.ts'

/**
 * Token do cadastro (S-01): o e-mail selado por 24 h com AES-256-GCM (`APP_ENCRYPTION_KEY`), para a tela do código
 * não precisar pedir o e-mail de novo. Fica só com o adaptador (cookie `HttpOnly`; na CLI, o arquivo de sessão). O
 * AAD amarra a cifra a este uso: uma cifra de outra coluna não serve como token.
 */

const AAD = 'cadastro.token:v1'
const CONTEUDO = z.object({ e: z.string().min(3).max(254), x: z.number().int() })

export function selarTokenCadastro(cripto: Cripto, email: string, expiraEmMs: number): string {
  return cripto.cifrar(JSON.stringify({ e: email, x: Math.floor(expiraEmMs / 1000) }), AAD)
}

/** `null` se o token foi adulterado, é de outra chave ou não tem o formato; `vencido` diz se passou da validade. */
export function abrirTokenCadastro(
  cripto: Cripto,
  token: string,
  agora: number = Date.now(),
): { email: string; vencido: boolean } | null {
  try {
    const conteudo = CONTEUDO.safeParse(JSON.parse(cripto.decifrar(token, AAD)))
    if (!conteudo.success) return null
    return { email: conteudo.data.e, vencido: conteudo.data.x * 1000 <= agora }
  } catch {
    return null
  }
}
