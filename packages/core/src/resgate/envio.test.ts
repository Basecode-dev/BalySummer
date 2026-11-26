import { describe, expect, test } from 'vitest'
import { cursorDoId } from '../conta/avisos.ts'
import { contexto, montarResgate } from './dubles.fixture.ts'
import { logistica } from './index.ts'

/**
 * S-22 (P-346, 26/11): um envio só por pessoa em Entregas. A lista por envio (nome abreviado, cursor opaco), o envio
 * de um brinde (só a logística) e o avanço do envio inteiro (ids, situação, código e link, modelo de cada ioiô). As
 * regras (dono, situação, entrega, endereço, saldo, um aviso e um e-mail) estão no pgTAP 054.
 */
type Amb = ReturnType<typeof montarResgate>
const chamar = <T>(
  servico: (
    deps: Amb['deps'],
    chamada: { entrada: unknown; token: string | null; ctx: ReturnType<typeof contexto> },
  ) => T,
  amb: Amb,
  token: string,
  entrada: unknown,
) => servico(amb.deps, { entrada, token, ctx: contexto() })

const LINK = 'https://rastreamento.correios.com.br/app/index.php'

const linha = {
  id: 41,
  participante: 'Juliana Pereira Souza',
  status: 'aprovado',
  rastreio: null,
  brindes: [
    { id: 41, protocolo: 'BALY-2026-000041', modelo: 'Ioiô Baly', pontos: 30 },
    { id: 57, protocolo: 'BALY-2026-000057', modelo: 'Fardo Baly', pontos: 45 },
  ],
  em: '2026-11-01T12:00:00.000Z',
  origem: 'faixa',
  confirmado_em: '2026-11-01T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
  atrasado: false,
  abertos_da_pessoa: 2,
}

const brinde = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  protocolo: `BALY-2026-0000${String(id)}`,
  status: 'aprovado',
  pontos: 30,
  entrega: 'casa',
  premio: { nome: '01 ioiô BALY', modelo: 'Ioiô Baly' },
  por_modelo: true,
  modelo_escolhido: null,
  rastreio: null,
  rastreio_url: null,
  confirmado_em: '2026-11-01T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
  atrasado: false,
  ...extra,
})

describe('logistica envios: uma linha por envio', () => {
  test('o grupo com os brindes, o nome abreviado e o cursor opaco; os filtros vão ao banco', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_logistics_by_shipment', () => ({
      data: { itens: [linha], proximo: 41 },
      error: null,
    }))
    const r = await chamar(logistica.envios, amb, amb.logistica.token, { status: 'aprovado', limite: 1 })
    expect(r).toEqual({
      ok: true,
      dados: { itens: [{ ...linha, participante: 'Juliana S.' }], proximo_cursor: cursorDoId(41) },
    })
    expect(amb.chamadasDe('redemptions_for_logistics_by_shipment')[0]?.args).toMatchObject({
      p_status: 'aprovado',
      p_protocolo: null,
      p_cursor: null,
      p_limite: 1,
    })
  })

  test('a gestão lista; leitura e participante, não', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_logistics_by_shipment', () => ({ data: { itens: [], proximo: null }, error: null }))
    expect(await chamar(logistica.envios, amb, amb.gestao.token, {})).toMatchObject({ ok: true })
    for (const conta of [amb.leitura, amb.participante]) {
      expect(await chamar(logistica.envios, amb, conta.token, {})).toMatchObject({ ok: false })
    }
    expect(amb.chamadasDe('redemptions_for_logistics_by_shipment')).toHaveLength(1)
  })
})

describe('logistica envio: os brindes do envio de um brinde', () => {
  test('os brindes, cada um com a situação e o modelo; os modelos com saldo', async () => {
    const amb = montarResgate()
    const dados = {
      ok: true,
      id: 57,
      brindes: [brinde(41), brinde(57, { por_modelo: false, premio: { nome: 'Fardo', modelo: 'Fardo Baly' } })],
      modelos_disponiveis: [{ id: 3, nome: 'Azul', disponivel: 4 }],
    }
    amb.responder('shipment_for_logistics', () => ({ data: dados, error: null }))
    const r = await chamar(logistica.envio, amb, amb.logistica.token, { id: 57 })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.brindes.map((b) => b.id)).toEqual([41, 57])
    expect(r.dados.modelos_disponiveis).toEqual([{ id: 3, nome: 'Azul', disponivel: 4 }])
    expect(amb.chamadasDe('shipment_for_logistics')[0]?.args).toMatchObject({ p_id: 57 })
  })

  test('só a logística: a gestão não abre o envio (só lista)', async () => {
    const amb = montarResgate()
    expect(await chamar(logistica.envio, amb, amb.gestao.token, { id: 57 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(amb.chamadasDe('shipment_for_logistics')).toHaveLength(0)
  })

  test('brinde que não existe → resgate_nao_encontrado', async () => {
    const amb = montarResgate()
    amb.lancar('shipment_for_logistics', 'redemption_not_found', 'P0002')
    expect(await chamar(logistica.envio, amb, amb.logistica.token, { id: 57 })).toEqual({
      ok: false,
      erro: 'resgate_nao_encontrado',
    })
  })
})

describe('logistica avancarEnvio: o envio inteiro de uma vez', () => {
  test('separar: os ids, a situação e o modelo de cada ioiô vão ao banco', async () => {
    const amb = montarResgate()
    amb.responder('advance_redemptions', () => ({
      data: { ok: true, ids: [41, 57], status: 'separado', rastreio: null, rastreio_url: null },
      error: null,
    }))
    const r = await chamar(logistica.avancarEnvio, amb, amb.logistica.token, {
      ids: [57, 41],
      para: 'separado',
      modelos: { '41': 3 },
    })
    expect(r).toEqual({ ok: true, dados: { ids: [41, 57], status: 'separado', rastreio: null, rastreio_url: null } })
    expect(amb.chamadasDe('advance_redemptions')[0]?.args).toMatchObject({
      p_ids: [57, 41],
      p_para: 'separado',
      p_rastreio: null,
      p_rastreio_url: null,
      p_modelos: { '41': 3 },
    })
  })

  test('enviar: um código e um link para todos', async () => {
    const amb = montarResgate()
    amb.responder('advance_redemptions', () => ({
      data: { ok: true, ids: [41, 57], status: 'enviado', rastreio: 'AB123456789BR', rastreio_url: LINK },
      error: null,
    }))
    expect(
      await chamar(logistica.avancarEnvio, amb, amb.logistica.token, {
        ids: [41, 57],
        para: 'enviado',
        rastreio: ' AB123456789BR ',
        rastreio_url: LINK,
      }),
    ).toMatchObject({ ok: true, dados: { status: 'enviado', rastreio: 'AB123456789BR' } })
    expect(amb.chamadasDe('advance_redemptions')[0]?.args).toMatchObject({
      p_rastreio: 'AB123456789BR',
      p_rastreio_url: LINK,
      p_modelos: null,
    })
  })

  test.each([
    ['redemptions_not_grouped', '22023', 'pedidos_nao_agrupados'],
    ['shipment_changed', 'P0001', 'envio_alterado'],
    ['model_required', '22023', 'modelo_obrigatorio'],
    ['model_out_of_stock', 'P0001', 'modelo_sem_saldo'],
    ['tracking_link_required', '22023', 'link_de_rastreio_obrigatorio'],
    ['not_released', 'P0001', 'resgate_em_conferencia'],
    ['account_flagged', '42501', 'conta_sinalizada'],
  ])('recusa do banco %s → %s', async (motivo, sqlstate, erro) => {
    const amb = montarResgate()
    amb.lancar('advance_redemptions', motivo, sqlstate)
    expect(await chamar(logistica.avancarEnvio, amb, amb.logistica.token, { ids: [41, 57], para: 'separado' })).toEqual(
      { ok: false, erro },
    )
  })

  test.each([
    ['nenhum id', { ids: [], para: 'separado' }],
    ['id repetido', { ids: [41, 41], para: 'separado' }],
    ['situação que não existe', { ids: [41], para: 'cancelado' }],
    ['modelo com chave que não é id', { ids: [41], para: 'separado', modelos: { x: 3 } }],
    ['campo a mais', { ids: [41], para: 'separado', status: 'enviado' }],
  ])('%s → entrada_invalida, sem chamar o banco', async (_caso, entrada) => {
    const amb = montarResgate()
    expect(await chamar(logistica.avancarEnvio, amb, amb.logistica.token, entrada)).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(amb.chamadasDe('advance_redemptions')).toHaveLength(0)
  })

  test('a gestão não avança', async () => {
    const amb = montarResgate()
    expect(await chamar(logistica.avancarEnvio, amb, amb.gestao.token, { ids: [41], para: 'separado' })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })
})
