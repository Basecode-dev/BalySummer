import { z } from 'zod'
import { cursorDoId } from '../conta/avisos.ts'
import { nomeAbreviado } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { SobrescritaSql } from '../nucleo/mapaSql.ts'
import { servico } from '../nucleo/servico.ts'
import {
  entradaAvancarEnvio,
  entradaId,
  entradaLogisticaListar,
  ORIGENS_DO_RESGATE,
  saidaAvancarEnvio,
  saidaLogisticaEnvio,
  saidaLogisticaEnvios,
  STATUS_DO_RESGATE,
} from './esquemas.ts'
import type { SaidaLogisticaEnvio, SaidaLogisticaEnvios } from './esquemas.ts'

/**
 * S-22 (P-346, 26/11, pedido da Baly): um envio só por pessoa em Entregas. A lista tem uma linha por grupo (dono,
 * situação, entrega, endereço e rastreio); o envio de um brinde reúne os que vão juntos (em preparo: aprovados e
 * separados do mesmo endereço; enviado: o mesmo rastreio); separar, enviar (um código e um link, um aviso e um e-mail
 * com a lista) e marcar como entregue valem para o envio inteiro, tudo ou nada. As regras ficam no banco (pgTAP 054).
 * Cancelar, "não entregue", reenviar e corrigir o rastreio continuam um a um (`logistica.ts`).
 */

const status = z.enum(STATUS_DO_RESGATE)
/** Conta sinalizada depois do pedido: a logística vê o motivo real (só resta cancelar, §4.4). */
const SINALIZADA: SobrescritaSql = { account_flagged: 'conta_sinalizada' }

const ENVIOS = z.object({
  itens: z.array(
    z.object({
      id: z.int().positive(),
      participante: z.string(),
      status,
      rastreio: z.string().nullable(),
      brindes: z
        .array(z.object({ id: z.int().positive(), protocolo: z.string(), modelo: z.string(), pontos: z.int() }))
        .min(1),
      em: z.string(),
      origem: z.enum(ORIGENS_DO_RESGATE),
      confirmado_em: z.string().nullable(),
      prazo_postagem_ate: z.string().nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo: z.int().positive().nullable(),
})

/** A lista por envio (logística e gestão): sem endereço; o nome sai abreviado. */
export const envios = servico({
  nome: 'logistica.envios',
  entrada: entradaLogisticaListar,
  saida: saidaLogisticaEnvios,
  papeis: ['logistica', 'gestao'],
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('redemptions_for_logistics_by_shipment', {
      p_status: dados.status ?? null,
      p_protocolo: dados.protocolo ?? null,
      p_cursor: dados.cursor ?? null,
      p_limite: dados.limite ?? 20,
    })
    if (!r.ok) return r
    const lido = ENVIOS.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const itens = lido.data.itens.map((item) => ({ ...item, participante: nomeAbreviado(item.participante) }))
    const proximo = lido.data.proximo
    return ok<SaidaLogisticaEnvios>({ itens, proximo_cursor: proximo === null ? null : cursorDoId(proximo) })
  },
})

const ENVIO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  brindes: z
    .array(
      z.object({
        id: z.int().positive(),
        protocolo: z.string(),
        status,
        pontos: z.int(),
        entrega: z.enum(['casa', 'retirada']),
        premio: z.object({ nome: z.string(), modelo: z.string() }),
        por_modelo: z.boolean(),
        modelo_escolhido: z.object({ id: z.int().positive(), nome: z.string() }).nullable(),
        rastreio: z.string().nullable(),
        rastreio_url: z.string().nullable(),
        confirmado_em: z.string().nullable(),
        prazo_postagem_ate: z.string().nullable(),
        atrasado: z.boolean(),
      }),
    )
    .min(1),
  modelos_disponiveis: z.array(z.object({ id: z.int().positive(), nome: z.string(), disponivel: z.int() })),
})

/** O envio de um brinde (só a logística): os brindes que vão juntos e os modelos com saldo. Sem endereço. */
export const envio = servico({
  nome: 'logistica.envio',
  entrada: entradaId,
  saida: saidaLogisticaEnvio,
  erros: ['resgate_nao_encontrado'],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.envio',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('shipment_for_logistics', { p_id: dados.id })
    if (!r.ok) return r
    const lido = ENVIO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { id, brindes, modelos_disponiveis } = lido.data
    return ok<SaidaLogisticaEnvio>({ id, brindes, modelos_disponiveis })
  },
})

const AVANCO = z.object({
  ok: z.literal(true),
  ids: z.array(z.int().positive()).min(1),
  status: z.enum(['separado', 'enviado', 'entregue']),
  rastreio: z.string().nullable(),
  rastreio_url: z.string().nullable(),
})

/**
 * Avançar o envio (só logística): `aprovado` → `separado` (o modelo de cada ioiô) → `enviado` (um código e um link)
 * → `entregue`, para todos os pedidos de uma vez.
 */
export const avancarEnvio = servico({
  nome: 'logistica.avancarEnvio',
  entrada: entradaAvancarEnvio,
  saida: saidaAvancarEnvio,
  erros: [
    'resgate_nao_encontrado',
    'conta_sinalizada',
    'conta_restrita',
    'pedidos_nao_agrupados',
    'envio_alterado',
    'resgate_em_conferencia',
    'rastreio_obrigatorio',
    'link_de_rastreio_obrigatorio',
    'link_de_rastreio_invalido',
    'modelo_obrigatorio',
    'modelo_sem_saldo',
    'modelo_nao_encontrado',
  ],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.avancarEnvio',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      'advance_redemptions',
      {
        p_ids: dados.ids,
        p_para: dados.para,
        p_rastreio: dados.rastreio ?? null,
        p_rastreio_url: dados.rastreio_url ?? null,
        p_modelos: dados.modelos ?? null,
      },
      { sobrescrita: SINALIZADA },
    )
    if (!r.ok) return r
    const lido = AVANCO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { ids, status: novo, rastreio, rastreio_url } = lido.data
    return ok({ ids, status: novo, rastreio, rastreio_url })
  },
})
