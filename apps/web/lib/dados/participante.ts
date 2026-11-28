import 'server-only'
import { cache } from 'react'
import { conta } from '@baly/core/conta'
import { verCupom } from '@baly/core/cupom'
import {
  cartela,
  historicoCupons,
  historicoResgates,
  rotuloDaAtividade,
  rotuloDaEtapa,
  rotuloDoCupom,
  rotuloDoResgate,
} from '@baly/core/leituras'
import type { FaixaDoParticipante, ItemHistoricoCupom, ItemHistoricoResgate } from '@baly/core/leituras/esquemas'
import { DATAS_DO_REGULAMENTO } from '@/components/site/dadosPublicos'
import { montarDatas } from '@/components/site/datas'
import type { DatasDaCampanha } from '@/components/site/datas'
import { etapasRestantes } from '@/lib/cartela/linhaDoTempo'
import { exigirSessao, nucleo, participante, publico } from '@/lib/servicos'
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
 * A faixa com o rótulo do status do brinde já pronto (o texto mora no core; o cliente não importa o serviço), com a
 * descrição e a URL pública da foto do brinde (brindes_especificacao).
 */
function faixaComRotulo(f: FaixaDoParticipante) {
  return {
    id: f.id,
    nome: f.nome,
    faixa_pontos: f.faixa_pontos,
    descricao: f.descricao,
    imagem_url: f.imagem_url,
    atingida: f.atingida,
    brinde: f.brinde === null ? null : { ...f.brinde, rotulo: rotuloDoResgate(f.brinde.status) },
  }
}

/**
 * A4 a A7 (S-09, R2): acumulado até o teto, pontos perdidos, em análise, as faixas com o brinde de cada uma, a próxima
 * faixa e a atividade, com os rótulos de status já prontos.
 */
export const lerCartela = cache(async () => {
  const r = exigirSessao(await (await participante()).chamar(cartela, {}), 'participante')
  if (!r.ok) return r
  const atividade = r.dados.atividade.map((a) => ({ ...a, situacao: rotuloDaAtividade(a.tipo, a.status) }))
  return { ok: true as const, dados: { ...r.dados, faixas: r.dados.faixas.map(faixaComRotulo), atividade } }
})

/** Um brinde concedido (H4, S-09) com o rótulo do status e de cada etapa da linha do tempo. */
export function brindeComRotulos(item: ItemHistoricoResgate) {
  return {
    ...item,
    rotulo: rotuloDoResgate(item.status),
    eventos: item.eventos.map((e) => ({ ...e, rotulo: rotuloDaEtapa(e.status) })),
    restantes: etapasRestantes(item.status).map((status) => ({ status, rotulo: rotuloDaEtapa(status) })),
  }
}

export type BrindeConcedido = ReturnType<typeof brindeComRotulos>

/** Brindes concedidos por faixa (S-09): a linha do tempo, o rastreio e o prazo de postagem. */
export const lerBrindes = cache(
  async (): Promise<
    Resposta<{ readonly itens: readonly BrindeConcedido[]; readonly proximo_cursor: string | null }>
  > => {
    const r = exigirSessao(await (await participante()).chamar(historicoResgates, { limite: 50 }), 'participante')
    return r.ok
      ? { ok: true, dados: { itens: r.dados.itens.map(brindeComRotulos), proximo_cursor: r.dados.proximo_cursor } }
      : r
  },
)

/** Endereço de entrega no perfil (S-09): só `{ cadastrado, resumo mascarado, atualizado_em }`. */
export const lerEndereco = cache(async () =>
  exigirSessao(await (await participante()).chamar(conta.endereco, {}), 'participante'),
)

/** F1. */
export const lerPerfil = cache(async () =>
  exigirSessao(await (await participante()).chamar(conta.perfil, {}), 'participante'),
)

/** S4 (`regras`): leitura pública, com o contexto do servidor. */
export const lerRegras = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.regras, {})
})

/**
 * As datas da campanha da área do participante (P-259, 08/11): do `regras`, como na página inicial; sem a leitura, as
 * do regulamento. No lugar das datas de exemplo do mockup do colega (o teste `datasDaCampanha` barra a volta delas).
 */
export const lerDatasDaCampanha = cache(async (): Promise<DatasDaCampanha> => {
  const regras = await lerRegras()
  return montarDatas(regras.ok ? regras.dados : null, DATAS_DO_REGULAMENTO)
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

/**
 * S-23: a tela do cupom (`/app/historico/cupom/[protocolo]`), pelo `leituras.cupom` do núcleo, que assina a URL de 60 s
 * da foto em uso (e descarta o caminho). Só o protocolo da rota vai na entrada; de outra pessoa ou inexistente,
 * `cupom_nao_encontrado` (a mesma resposta). A tela nunca é pedida por prefetch: cada abertura conta no limite.
 */
export const lerCupomDoParticipante = cache(async (protocolo: string) =>
  exigirSessao(await (await participante()).chamar(nucleo().leituras.cupom, { protocolo }), 'participante'),
)
