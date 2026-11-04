import 'server-only'
import { cache } from 'react'
import { conta } from '@baly/core/conta'
import { verCupom } from '@baly/core/cupom'
import { cartela, historicoCupons, rotuloDaAtividade, rotuloDoCupom } from '@baly/core/leituras'
import type { ItemHistoricoCupom } from '@baly/core/leituras/esquemas'
import { exigirSessao, participante, publico } from '@/lib/servicos'
import type { Resposta } from '@/lib/servicos'

/**
 * Leituras do participante para os Server Components (semente da frente base; a frente participante acrescenta as
 * suas aqui). `cache()` do React: o layout e a página que pedem o mesmo resumo na mesma requisição chamam o serviço
 * uma vez só. Erro de sessão vira redirecionamento para `/entrar`.
 */
export const lerResumo = cache(async () =>
  exigirSessao(await (await participante()).chamar(conta.resumo, {}), 'participante'),
)

/**
 * A4 a A7, com o rótulo do status de cada atividade já pronto (o texto mora no core). Fase 2 (S-09, R2): a mesma
 * chamada passa a trazer `faixas` e `proxima_faixa`.
 */
export const lerCartela = cache(async () => {
  const r = exigirSessao(await (await participante()).chamar(cartela, {}), 'participante')
  if (!r.ok) return r
  const atividade = r.dados.atividade.map((a) => ({ ...a, situacao: rotuloDaAtividade(a.tipo, a.status) }))
  return { ok: true as const, dados: { ...r.dados, atividade } }
})

/** F1. */
export const lerPerfil = cache(async () =>
  exigirSessao(await (await participante()).chamar(conta.perfil, {}), 'participante'),
)

/** S4 (`regras`): leitura pública, com o contexto do servidor. */
export const lerRegras = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.regras, {})
})

/** S3 (`catalogo`): só os produtos ativos. */
export const lerCatalogo = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.catalogo, {})
})

/** O item do histórico com o rótulo do status já pronto (o texto mora no core; o cliente não importa o serviço). */
export type CupomDoHistorico = ItemHistoricoCupom & { readonly rotulo: string }

export function comRotulo(item: ItemHistoricoCupom): CupomDoHistorico {
  return { ...item, rotulo: rotuloDoCupom(item.status, item.corrigido) }
}

export interface PaginaDeCupons {
  readonly itens: readonly CupomDoHistorico[]
  readonly proximo_cursor: string | null
}

/** H2: a primeira página do histórico de notas. */
export const lerHistoricoCupons = cache(async (): Promise<Resposta<PaginaDeCupons>> => {
  const r = exigirSessao(await (await participante()).chamar(historicoCupons, {}), 'participante')
  return r.ok ? { ok: true, dados: { itens: r.dados.itens.map(comRotulo), proximo_cursor: r.dados.proximo_cursor } } : r
})

/** K6: um cupom do próprio participante pelo protocolo (`C-123`); de outra pessoa, `cupom_nao_encontrado`. */
export const lerCupom = cache(async (protocolo: string) => {
  const r = exigirSessao(await (await participante()).chamar(verCupom, { id: protocolo }), 'participante')
  return r.ok ? { ok: true as const, dados: comRotulo(r.dados) } : r
})
