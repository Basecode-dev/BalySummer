import { z } from 'zod'
import { falha, ok } from './erros.ts'
import type { Resultado } from './erros.ts'

declare const marcaSessao: unique symbol

export interface MetodoAutenticacao {
  readonly method: string
  readonly timestamp: number
}

/**
 * Quem chama, com a sessão do Auth. Só nasce aqui, de `getClaims()` verificado (ES256 com `kid`, verificação local);
 * o lint proíbe `as SessaoVerificada` fora deste arquivo. Nenhum serviço recebe `userId: string` solto: a função SQL
 * recebe `p_user_id` + `p_session_id` daqui e confere no banco se a sessão ainda vale (D34), porque a verificação
 * local não sabe de `signOut`. Nada vem de `user_metadata` (o usuário o edita).
 */
export interface SessaoVerificada {
  readonly user_id: string
  readonly session_id: string
  readonly aal: 'aal1' | 'aal2'
  readonly amr: readonly MetodoAutenticacao[]
  readonly [marcaSessao]: 'SessaoVerificada'
}

/** O pedaço do cliente do Auth que a verificação usa (o `auth` do supabase-js cabe aqui; os testes usam dublês). */
export interface VerificadorJwt {
  getClaims(jwt: string): Promise<{ data: { claims: unknown } | null; error: { name?: string } | null }>
}

export type VerificadorDeSessao = (
  token: string,
) => Promise<Resultado<SessaoVerificada, 'nao_autenticado' | 'sessao_encerrada' | 'servico_pausado'>>

/** Um access token do Supabase tem ~1 KB; acima disto nem vale verificar. */
const TAMANHO_MAXIMO_DO_TOKEN = 8_192

export function criarVerificadorDeSessao(
  auth: VerificadorJwt,
  opcoes: { readonly emissor: string },
): VerificadorDeSessao {
  const esquema = z.object({
    iss: z.literal(opcoes.emissor),
    sub: z.uuid(),
    session_id: z.uuid(),
    role: z.literal('authenticated'),
    aal: z.enum(['aal1', 'aal2']),
    amr: z.array(z.object({ method: z.string().min(1).max(40), timestamp: z.number().int() })).max(10),
    is_anonymous: z.literal(false).optional(),
  })

  return async (token) => {
    if (token === '') return falha('nao_autenticado')
    if (token.length > TAMANHO_MAXIMO_DO_TOKEN) return falha('sessao_encerrada')

    const { data, error } = await auth.getClaims(token)
    if (error?.name === 'AuthRetryableFetchError') return falha('servico_pausado')
    if (error !== null || data === null) return falha('sessao_encerrada')

    const claims = esquema.safeParse(data.claims)
    if (!claims.success) return falha('sessao_encerrada')
    const { sub, session_id, aal, amr } = claims.data
    const sessao = {
      user_id: sub,
      session_id,
      aal,
      amr: Object.freeze(amr.map(({ method, timestamp }) => Object.freeze({ method, timestamp }))),
    }
    return ok(Object.freeze(sessao) as SessaoVerificada)
  }
}
