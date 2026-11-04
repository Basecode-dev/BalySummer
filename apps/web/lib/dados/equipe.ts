import 'server-only'
import { cache } from 'react'
import { equipe as servicosDaEquipe } from '@baly/core/admin'
import { equipe, exigirSessao } from '@/lib/servicos'

/**
 * Leituras da equipe para os Server Components (semente da frente base; a frente painel acrescenta as suas aqui).
 * `admin eu` (Q6) uma vez por requisição; sessão ausente, vencida (8 h) ou sem TOTP vira redirecionamento para
 * `/admin/entrar`.
 */
export const lerEu = cache(async () => exigirSessao(await (await equipe()).chamar(servicosDaEquipe.eu, {}), 'equipe'))
