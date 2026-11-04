import 'server-only'
import { cache } from 'react'
import { conta } from '@baly/core/conta'
import { exigirSessao, participante } from '@/lib/servicos'

/**
 * Leituras do participante para os Server Components (semente da frente base; a frente participante acrescenta as
 * suas aqui). `cache()` do React: o layout e a página que pedem o mesmo resumo na mesma requisição chamam o serviço
 * uma vez só. Erro de sessão vira redirecionamento para `/entrar`.
 */
export const lerResumo = cache(async () =>
  exigirSessao(await (await participante()).chamar(conta.resumo, {}), 'participante'),
)
