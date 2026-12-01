import { describe, expect, test } from 'vitest'
import { contexto, montarResgate, PROJETO } from './dubles.fixture.ts'
import { estoque, premios, produtosEquipe } from './index.ts'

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

const IDEM = '8f6c2b1e-4d3a-4b5c-9e7f-0a1b2c3d4e5f'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const FOTO = '3/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg'

const PREMIO = {
  premio_id: 3,
  nome: 'Garrafa',
  modelo: 'Inox 500 ml',
  faixa_pontos: 30,
  descricao: '01 garrafa inox\n+ 01 adesivo',
  estoque_total: 500,
  reservado: 10,
  entregue: 2,
  disponivel: 490,
  pct_restante: 98,
  estado: 'disponivel',
  ativo: true,
  valor_mercado: 19.9,
  teve_resgate: true,
}

/** Como `stock_list` devolve (brindes_especificacao: a descrição e o caminho da foto). */
const ITEM_DO_BANCO = { ...PREMIO, imagem_path: FOTO }

/** O que o serviço devolve: a URL pública no lugar do caminho. */
const ITEM_DO_ESTOQUE = {
  ...PREMIO,
  imagem_url: `${PROJETO}/storage/v1/object/public/premios/${FOTO}`,
  // S-13: o banco sem a coluna (antes do `aplicar`) vale como faixa comum.
  por_modelo: false,
  // S-28: o banco sem a coluna (antes do `aplicar`) vale como sem nome no estoque.
  nome_no_estoque: null,
}

// ── S-28: estoque por item ──────────────────────────────────────────────────────────────────────────────────────

const RITMO = {
  dias: 14,
  desde: '2026-11-17T15:00:00.000+00:00',
  faixas: [
    { premio_id: 2, concedidos: 20 },
    { premio_id: 4, concedidos: 10 },
  ],
}

describe('estoque por item (S-28)', () => {
  test('listar devolve o nome do item no estoque', async () => {
    const amb = montarResgate()
    amb.responder('stock_list', () => ({ data: [{ ...ITEM_DO_BANCO, nome_no_estoque: 'Minicooler' }], error: null }))
    expect(await chamar(estoque.listar, amb, amb.logistica.token, {})).toEqual({
      ok: true,
      dados: [{ ...ITEM_DO_ESTOQUE, nome_no_estoque: 'Minicooler' }],
    })
  })

  test('ritmo: logística, auditor e gestão; leitura não', async () => {
    const amb = montarResgate()
    amb.responder('stock_pace', () => ({ data: RITMO, error: null }))
    for (const conta of [amb.logistica, amb.auditor, amb.gestao]) {
      expect(await chamar(estoque.ritmo, amb, conta.token, {})).toEqual({ ok: true, dados: RITMO })
    }
    expect(amb.chamadasDe('stock_pace')).toHaveLength(3)
    expect(await chamar(estoque.ritmo, amb, amb.leitura.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('ritmo: resposta fora do formato → erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('stock_pace', () => ({
      data: { ...RITMO, faixas: [{ premio_id: 2, concedidos: -1 }] },
      error: null,
    }))
    expect(await chamar(estoque.ritmo, amb, amb.logistica.token, {})).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

// ── S-13: estoque por modelo de ioiô ────────────────────────────────────────────────────────────────────────────

const MODELOS = {
  modelos: [{ id: 7, nome: 'Melancia', estoque_total: 40, separado: 3, disponivel: 37, ativo: true }],
  estoque: { total: 40, separado: 3, em_maos: 37, pendentes: 5, restante: 32 },
  faixas: [{ premio_id: 2, nome: '01 ioiô BALY', faixa_pontos: 30, ativo: true }],
}

describe('estoque por modelo de ioiô (S-13)', () => {
  test('listar a faixa por modelo: o banco diz por_modelo; sem a migração, vale falso', async () => {
    const amb = montarResgate()
    amb.responder('stock_list', () => ({ data: [{ ...ITEM_DO_BANCO, por_modelo: true }], error: null }))
    expect(await chamar(estoque.listar, amb, amb.logistica.token, {})).toEqual({
      ok: true,
      dados: [{ ...ITEM_DO_ESTOQUE, por_modelo: true }],
    })
  })

  test('modelos: logística, auditor e gestão; leitura não', async () => {
    const amb = montarResgate()
    amb.responder('stock_models', () => ({ data: MODELOS, error: null }))
    for (const conta of [amb.logistica, amb.auditor, amb.gestao]) {
      expect(await chamar(estoque.modelos, amb, conta.token, {})).toEqual({ ok: true, dados: MODELOS })
    }
    expect(await chamar(estoque.modelos, amb, amb.leitura.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('criar: o nome vai sem espaços sobrando; curto, longo ou com < > recusado no campo; repetido → modelo_existente', async () => {
    const amb = montarResgate()
    amb.responder('create_reward_model', () => ({ data: { ok: true, id: 9, nome: 'Uva Verde' }, error: null }))
    expect(await chamar(estoque.modeloCriar, amb, amb.logistica.token, { nome: '  Uva   Verde ' })).toEqual({
      ok: true,
      dados: { id: 9, nome: 'Uva Verde' },
    })
    expect(amb.chamadasDe('create_reward_model')[0]?.args).toMatchObject({ p_nome: 'Uva Verde' })
    for (const nome of ['X', 'a'.repeat(61), 'Uva <b>']) {
      expect(await chamar(estoque.modeloCriar, amb, amb.logistica.token, { nome })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { nome: 'nome_do_modelo_invalido' },
      })
    }
    amb.lancar('create_reward_model', 'model_exists')
    expect(await chamar(estoque.modeloCriar, amb, amb.auditor.token, { nome: 'Melancia' })).toEqual({
      ok: false,
      erro: 'modelo_existente',
    })
  })

  test('remover: apagado ou desativado; com saldo → modelo_com_saldo', async () => {
    const amb = montarResgate()
    amb.responder('remove_reward_model', () => ({ data: { ok: true, id: 7, removido: 'desativado' }, error: null }))
    expect(await chamar(estoque.modeloRemover, amb, amb.gestao.token, { id: 7 })).toEqual({
      ok: true,
      dados: { id: 7, removido: 'desativado' },
    })
    amb.lancar('remove_reward_model', 'model_has_stock')
    expect(await chamar(estoque.modeloRemover, amb, amb.logistica.token, { id: 7 })).toEqual({
      ok: false,
      erro: 'modelo_com_saldo',
    })
  })

  test('repor: logística e gestão, com idem (gerado se não vier); auditor não repõe', async () => {
    const amb = montarResgate()
    amb.responder('restock_model', () => ({
      data: { ok: true, id: 7, estoque_total: 50, disponivel: 47, repetido: true },
      error: null,
    }))
    expect(
      await chamar(estoque.modeloRepor, amb, amb.logistica.token, { modelo_id: 7, quantidade: 10, idem: IDEM }),
    ).toEqual({ ok: true, dados: { id: 7, estoque_total: 50, disponivel: 47, repetido: true } })
    expect(amb.chamadasDe('restock_model')[0]?.args).toMatchObject({ p_id: 7, p_quantidade: 10, p_idem: IDEM })
    await chamar(estoque.modeloRepor, amb, amb.gestao.token, { modelo_id: 7, quantidade: 1 })
    expect(amb.chamadasDe('restock_model')[1]?.args.p_idem).toMatch(UUID)
    expect(await chamar(estoque.modeloRepor, amb, amb.auditor.token, { modelo_id: 7, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('ajustar: auditor e gestão; abaixo do separado → estoque_abaixo_reservado; logística não ajusta', async () => {
    const amb = montarResgate()
    amb.lancar('adjust_model_stock', 'stock_below_reserved')
    const entrada = { modelo_id: 7, estoque_total: 1, motivo: 'avaria' }
    expect(await chamar(estoque.modeloAjustar, amb, amb.auditor.token, entrada)).toEqual({
      ok: false,
      erro: 'estoque_abaixo_reservado',
    })
    expect(amb.chamadasDe('adjust_model_stock')[0]?.args).toMatchObject({ p_id: 7, p_total: 1, p_motivo: 'avaria' })
    expect(await chamar(estoque.modeloAjustar, amb, amb.logistica.token, entrada)).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('repor ou ajustar a própria faixa por modelo → estoque_por_modelo', async () => {
    const amb = montarResgate()
    amb.lancar('restock', 'stock_by_model')
    amb.lancar('adjust_stock', 'stock_by_model')
    expect(await chamar(estoque.repor, amb, amb.logistica.token, { premio_id: 2, quantidade: 5 })).toEqual({
      ok: false,
      erro: 'estoque_por_modelo',
    })
    expect(await chamar(estoque.ajustar, amb, amb.gestao.token, { premio_id: 2, estoque_total: 5 })).toEqual({
      ok: false,
      erro: 'estoque_por_modelo',
    })
  })
})

// ── S-15: o fardo, peça comum às faixas de 45, 75 e 200 ─────────────────────────────────────────────────────────

const FARDO = {
  id: 1,
  nome: 'Fardo Baly Limão',
  estoque_total: 360,
  reservado: 164,
  entregue: 0,
  disponivel: 196,
  pct_restante: 54.4,
  estado: 'disponivel',
  faixas: [
    { premio_id: 3, nome: '1 FD Baly Limão + Energito', faixa_pontos: 45, ativo: true },
    { premio_id: 5, nome: '1 FD Baly + Cooler', faixa_pontos: 75, ativo: true },
  ],
}

describe('peças comuns às faixas (S-15)', () => {
  test('pecas: logística, auditor e gestão; leitura não', async () => {
    const amb = montarResgate()
    amb.responder('stock_parts', () => ({ data: [FARDO], error: null }))
    for (const conta of [amb.logistica, amb.auditor, amb.gestao]) {
      expect(await chamar(estoque.pecas, amb, conta.token, {})).toEqual({ ok: true, dados: [FARDO] })
    }
    expect(await chamar(estoque.pecas, amb, amb.leitura.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('pecas: resposta fora do formato → erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('stock_parts', () => ({ data: [{ ...FARDO, estado: 'outro' }], error: null }))
    expect(await chamar(estoque.pecas, amb, amb.logistica.token, {})).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('repor: logística e gestão, com idem (gerado se não vier); auditor não repõe; peça que não existe', async () => {
    const amb = montarResgate()
    amb.responder('restock_part', () => ({
      data: { ok: true, id: 1, estoque_total: 400, disponivel: 236, estado: 'disponivel', repetido: true },
      error: null,
    }))
    expect(
      await chamar(estoque.pecaRepor, amb, amb.logistica.token, { peca_id: 1, quantidade: 40, idem: IDEM }),
    ).toEqual({ ok: true, dados: { id: 1, estoque_total: 400, disponivel: 236, estado: 'disponivel', repetido: true } })
    expect(amb.chamadasDe('restock_part')[0]?.args).toMatchObject({ p_id: 1, p_quantidade: 40, p_idem: IDEM })
    await chamar(estoque.pecaRepor, amb, amb.gestao.token, { peca_id: 1, quantidade: 1 })
    expect(amb.chamadasDe('restock_part')[1]?.args.p_idem).toMatch(UUID)
    expect(await chamar(estoque.pecaRepor, amb, amb.auditor.token, { peca_id: 1, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    amb.lancar('restock_part', 'part_not_found', 'P0002')
    expect(await chamar(estoque.pecaRepor, amb, amb.logistica.token, { peca_id: 9, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'peca_nao_encontrada',
    })
  })

  test('repor: a resposta de outra peça → erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('restock_part', () => ({
      data: { ok: true, id: 2, estoque_total: 1, disponivel: 1, estado: 'disponivel' },
      error: null,
    }))
    expect(await chamar(estoque.pecaRepor, amb, amb.logistica.token, { peca_id: 1, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })

  test('ajustar: auditor e gestão; abaixo do reservado → estoque_abaixo_reservado; logística não ajusta', async () => {
    const amb = montarResgate()
    amb.responder('adjust_part_stock', () => ({
      data: { ok: true, id: 1, estoque_total: 300, disponivel: 136, estado: 'disponivel' },
      error: null,
    }))
    const entrada = { peca_id: 1, estoque_total: 300, motivo: 'contagem' }
    expect(await chamar(estoque.pecaAjustar, amb, amb.gestao.token, entrada)).toEqual({
      ok: true,
      dados: { id: 1, estoque_total: 300, disponivel: 136, estado: 'disponivel' },
    })
    expect(amb.chamadasDe('adjust_part_stock')[0]?.args).toMatchObject({ p_id: 1, p_total: 300, p_motivo: 'contagem' })
    expect(await chamar(estoque.pecaAjustar, amb, amb.logistica.token, entrada)).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    amb.lancar('adjust_part_stock', 'stock_below_reserved')
    expect(await chamar(estoque.pecaAjustar, amb, amb.auditor.token, { peca_id: 1, estoque_total: 1 })).toEqual({
      ok: false,
      erro: 'estoque_abaixo_reservado',
    })
    expect(amb.chamadasDe('adjust_part_stock')[1]?.args).toMatchObject({ p_motivo: null })
  })

  test('entrada: peça, quantidade e total validados no campo', async () => {
    const amb = montarResgate()
    expect(await chamar(estoque.pecaRepor, amb, amb.logistica.token, { peca_id: 0, quantidade: 1 })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(await chamar(estoque.pecaAjustar, amb, amb.gestao.token, { peca_id: 1, estoque_total: -1 })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(amb.chamadasDe('restock_part')).toHaveLength(0)
    expect(amb.chamadasDe('adjust_part_stock')).toHaveLength(0)
  })
})

describe('estoque (T1, T2, G8)', () => {
  test('listar: logística, auditor e gestão; leitura não', async () => {
    const amb = montarResgate()
    amb.responder('stock_list', () => ({ data: [ITEM_DO_BANCO], error: null }))
    for (const conta of [amb.logistica, amb.auditor, amb.gestao]) {
      expect(await chamar(estoque.listar, amb, conta.token, {})).toEqual({ ok: true, dados: [ITEM_DO_ESTOQUE] })
    }
    expect(await chamar(estoque.listar, amb, amb.leitura.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('brindes_especificacao: listar sem foto devolve imagem_url nulo; caminho fora do formato não vira URL', async () => {
    const amb = montarResgate()
    amb.responder('stock_list', () => ({
      data: [
        { ...ITEM_DO_BANCO, imagem_path: null, descricao: null },
        { ...ITEM_DO_BANCO, premio_id: 4, imagem_path: '../segredo.jpg' },
      ],
      error: null,
    }))
    const r = await chamar(estoque.listar, amb, amb.auditor.token, {})
    expect(r.ok && r.dados.map((p) => [p.descricao, p.imagem_url])).toEqual([
      [null, null],
      ['01 garrafa inox\n+ 01 adesivo', null],
    ])
    expect(JSON.stringify(r)).not.toMatch(/imagem_path/)
  })

  test('brindes_especificacao: banco ainda sem a migração (sem descrição nem caminho): sai com nulos', async () => {
    const amb = montarResgate()
    amb.responder('stock_list', () => ({ data: [{ ...PREMIO, descricao: undefined, imagem_url: null }], error: null }))
    const r = await chamar(estoque.listar, amb, amb.auditor.token, {})
    expect(r).toMatchObject({ ok: true, dados: [{ premio_id: 3, descricao: null, imagem_url: null }] })
  })

  test('repor: logística e gestão; auditor não repõe', async () => {
    const amb = montarResgate()
    amb.responder('restock', () => ({
      data: { ok: true, id: 3, estoque_total: 600, disponivel: 590, estado: 'disponivel', repetido: false },
      error: null,
    }))
    const r = await chamar(estoque.repor, amb, amb.logistica.token, { premio_id: 3, quantidade: 100 })
    expect(r).toEqual({
      ok: true,
      dados: { estoque_total: 600, disponivel: 590, estado: 'disponivel', repetido: false },
    })
    expect(amb.chamadasDe('restock')[0]?.args).toMatchObject({ p_reward_id: 3, p_quantidade: 100 })
    expect(await chamar(estoque.repor, amb, amb.auditor.token, { premio_id: 3, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('S07-P11: repor 0 ou acima do teto → quantidade_invalida no campo; o banco também recusa', async () => {
    const amb = montarResgate()
    for (const quantidade of [0, 10_001, 1.5]) {
      expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { quantidade: 'quantidade_invalida' },
      })
    }
    amb.lancar('restock', 'invalid_quantity', '22023')
    expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 5 })).toEqual({
      ok: false,
      erro: 'quantidade_invalida',
    })
  })

  test('ajustar: auditor e gestão; logística não ajusta; abaixo do reservado → estoque_abaixo_reservado', async () => {
    const amb = montarResgate()
    amb.lancar('adjust_stock', 'stock_below_reserved')
    const entrada = { premio_id: 3, estoque_total: 5, motivo: 'contagem' }
    expect(await chamar(estoque.ajustar, amb, amb.auditor.token, entrada)).toEqual({
      ok: false,
      erro: 'estoque_abaixo_reservado',
    })
    expect(amb.chamadasDe('adjust_stock')[0]?.args).toMatchObject({ p_reward_id: 3, p_total: 5, p_motivo: 'contagem' })
    expect(await chamar(estoque.ajustar, amb, amb.logistica.token, entrada)).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('ajustar: motivo fora da lista fechada → entrada_invalida; sem motivo, nulo', async () => {
    const amb = montarResgate()
    const r = await chamar(estoque.ajustar, amb, amb.gestao.token, { premio_id: 3, estoque_total: 5, motivo: 'texto' })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    amb.responder('adjust_stock', () => ({
      data: { ok: true, id: 3, estoque_total: 5, disponivel: 0, estado: 'esgotado' },
      error: null,
    }))
    await chamar(estoque.ajustar, amb, amb.gestao.token, { premio_id: 3, estoque_total: 5 })
    expect(amb.chamadasDe('adjust_stock')[0]?.args.p_motivo).toBeNull()
  })

  test('P-130: repor com idem → p_idem; repetido do banco passa; sem idem, o serviço gera um uuid', async () => {
    const amb = montarResgate()
    amb.responder('restock', (args) => ({
      data: { ok: true, estoque_total: 600, disponivel: 590, estado: 'disponivel', repetido: args.p_idem === IDEM },
      error: null,
    }))
    expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 100, idem: IDEM })).toEqual({
      ok: true,
      dados: { estoque_total: 600, disponivel: 590, estado: 'disponivel', repetido: true },
    })
    expect(amb.chamadasDe('restock')[0]?.args.p_idem).toBe(IDEM)

    const gerado = await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 100 })
    expect(gerado).toMatchObject({ ok: true, dados: { repetido: false } })
    expect(String(amb.chamadasDe('restock')[1]?.args.p_idem)).toMatch(UUID)
    await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 100 })
    // Cada pedido sem idem é um pedido novo (o idem gerado nunca se repete).
    expect(amb.chamadasDe('restock')[2]?.args.p_idem).not.toBe(amb.chamadasDe('restock')[1]?.args.p_idem)
  })

  test('P-130: mesmo idem com outra quantidade → idem_reutilizado (lançado ou devolvido); idem que não é uuid → campo', async () => {
    const amb = montarResgate()
    amb.lancar('restock', 'idem_reutilizado')
    expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 7, idem: IDEM })).toEqual({
      ok: false,
      erro: 'idem_reutilizado',
    })
    amb.responder('restock', () => ({ data: { ok: false, motivo: 'idem_reutilizado' }, error: null }))
    expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 7, idem: IDEM })).toEqual({
      ok: false,
      erro: 'idem_reutilizado',
    })
    const r = await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 3, quantidade: 7, idem: 'abc' })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { idem: 'entrada_invalida' } })
  })

  test('prêmio inexistente → premio_indisponivel', async () => {
    const amb = montarResgate()
    amb.lancar('restock', 'reward_not_found', 'P0002')
    expect(await chamar(estoque.repor, amb, amb.gestao.token, { premio_id: 99, quantidade: 1 })).toEqual({
      ok: false,
      erro: 'premio_indisponivel',
    })
  })
})

describe('produtos da equipe (G1 a G3)', () => {
  test('pontos: auditor e gestão; vale só para cupons novos (vale_desde)', async () => {
    const amb = montarResgate()
    amb.responder('set_product_points', () => ({
      data: { ok: true, sku: 'trad', pontos_antes: 1, pontos_depois: 2, vale_desde: '2026-10-26T12:00:00.000Z' },
      error: null,
    }))
    const r = await chamar(produtosEquipe.pontos, amb, amb.auditor.token, { sku: 'trad', pontos: 2 })
    expect(r).toEqual({
      ok: true,
      dados: { sku: 'trad', pontos_antes: 1, pontos_depois: 2, vale_desde: '2026-10-26T12:00:00.000Z' },
    })
    expect(await chamar(produtosEquipe.pontos, amb, amb.logistica.token, { sku: 'trad', pontos: 2 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('pontos fora de 1 a 1.000 → pontos_invalidos no campo; SKU inexistente → sku_inexistente', async () => {
    const amb = montarResgate()
    expect(await chamar(produtosEquipe.pontos, amb, amb.gestao.token, { sku: 'trad', pontos: 1001 })).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { pontos: 'pontos_invalidos' },
    })
    amb.lancar('set_product_points', 'product_not_found', 'P0002')
    expect(await chamar(produtosEquipe.pontos, amb, amb.gestao.token, { sku: 'nada', pontos: 2 })).toEqual({
      ok: false,
      erro: 'sku_inexistente',
    })
  })

  // 09/11: mudar o nome do produto no painel (só o nome; a embalagem fica).
  test('nome: auditor e gestão; o nome chega ao banco sem espaços sobrando', async () => {
    const amb = montarResgate()
    const recebidos: unknown[] = []
    amb.responder('set_product_name', (args) => {
      recebidos.push(args.p_nome)
      return { data: { ok: true, sku: 'limao', nome_antes: 'Baly Limão', nome_depois: args.p_nome }, error: null }
    })
    const r = await chamar(produtosEquipe.nome, amb, amb.auditor.token, {
      sku: 'limao',
      nome: '  Baly   Limão Siciliano ',
    })
    expect(r).toEqual({
      ok: true,
      dados: { sku: 'limao', nome_antes: 'Baly Limão', nome_depois: 'Baly Limão Siciliano' },
    })
    expect(recebidos).toEqual(['Baly Limão Siciliano'])
    expect((await chamar(produtosEquipe.nome, amb, amb.gestao.token, { sku: 'limao', nome: 'Baly Limão' })).ok).toBe(
      true,
    )
    expect(await chamar(produtosEquipe.nome, amb, amb.logistica.token, { sku: 'limao', nome: 'Baly Limão' })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    // O participante nem chega ao papel: a equipe exige o segundo fator.
    expect(
      await chamar(produtosEquipe.nome, amb, amb.participante.token, { sku: 'limao', nome: 'Baly Limão' }),
    ).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
  })

  test.each([['B'], ['   '], ['a'.repeat(81)], [`Baly${String.fromCharCode(7)}Limão`], [42]])(
    'nome inválido (%j) → nome_do_produto_invalido no campo, sem chamar o banco',
    async (nome) => {
      const amb = montarResgate()
      let chamou = false
      amb.responder('set_product_name', () => {
        chamou = true
        return { data: null, error: null }
      })
      expect(await chamar(produtosEquipe.nome, amb, amb.gestao.token, { sku: 'limao', nome })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { nome: 'nome_do_produto_invalido' },
      })
      expect(chamou).toBe(false)
    },
  )

  test('nome: recusa do banco vira o erro do contrato; SKU inexistente → sku_inexistente', async () => {
    const amb = montarResgate()
    amb.lancar('set_product_name', 'invalid_product_name', '22023')
    expect(await chamar(produtosEquipe.nome, amb, amb.gestao.token, { sku: 'limao', nome: 'Baly Limão' })).toEqual({
      ok: false,
      erro: 'nome_do_produto_invalido',
    })
    amb.lancar('set_product_name', 'product_not_found', 'P0002')
    expect(await chamar(produtosEquipe.nome, amb, amb.gestao.token, { sku: 'nada', nome: 'Baly Limão' })).toEqual({
      ok: false,
      erro: 'sku_inexistente',
    })
  })

  // S-17 (26/11): editar o nome e a embalagem do produto de uma vez.
  test('editar: auditor e gestão; o nome e a embalagem chegam ao banco sem espaços sobrando', async () => {
    const amb = montarResgate()
    const recebidos: unknown[] = []
    amb.responder('edit_product', (args) => {
      recebidos.push([args.p_sku, args.p_nome, args.p_embalagem])
      return {
        data: {
          ok: true,
          sku: 'kids_limao_200',
          nome_antes: 'Baly Kids Limão',
          nome_depois: args.p_nome,
          embalagem_antes: '200 ml',
          embalagem_depois: args.p_embalagem,
        },
        error: null,
      }
    })
    const r = await chamar(produtosEquipe.editar, amb, amb.auditor.token, {
      sku: 'kids_limao_200',
      nome: ' Baly  Kids Limão ',
      embalagem: ' 220 	 ml ',
    })
    expect(r).toEqual({
      ok: true,
      dados: {
        sku: 'kids_limao_200',
        nome_antes: 'Baly Kids Limão',
        nome_depois: 'Baly Kids Limão',
        embalagem_antes: '200 ml',
        embalagem_depois: '220 ml',
      },
    })
    expect(recebidos).toEqual([['kids_limao_200', 'Baly Kids Limão', '220 ml']])
    const entrada = { sku: 'kids_limao_200', nome: 'Baly Kids Limão', embalagem: '220 ml' }
    expect((await chamar(produtosEquipe.editar, amb, amb.gestao.token, entrada)).ok).toBe(true)
    expect(await chamar(produtosEquipe.editar, amb, amb.logistica.token, entrada)).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(await chamar(produtosEquipe.editar, amb, amb.participante.token, entrada)).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
  })

  test.each([[''], ['   '], ['a'.repeat(41)], [`2${String.fromCharCode(7)}L`], [42], [undefined]])(
    'editar: embalagem inválida (%j) → embalagem_do_produto_invalida no campo, sem chamar o banco',
    async (embalagem) => {
      const amb = montarResgate()
      let chamou = false
      amb.responder('edit_product', () => {
        chamou = true
        return { data: null, error: null }
      })
      expect(
        await chamar(produtosEquipe.editar, amb, amb.gestao.token, { sku: 'limao', nome: 'Baly Limão', embalagem }),
      ).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { embalagem: 'embalagem_do_produto_invalida' },
      })
      expect(chamou).toBe(false)
    },
  )

  test('editar: nome inválido → nome_do_produto_invalido no campo; a embalagem de 40 caracteres passa', async () => {
    const amb = montarResgate()
    expect(
      await chamar(produtosEquipe.editar, amb, amb.gestao.token, { sku: 'limao', nome: 'B', embalagem: '2 L' }),
    ).toEqual({ ok: false, erro: 'entrada_invalida', campos: { nome: 'nome_do_produto_invalido' } })
    amb.responder('edit_product', (args) => ({
      data: {
        ok: true,
        sku: 'limao',
        nome_antes: 'Baly Limão',
        nome_depois: 'Baly Limão',
        embalagem_antes: '2 L',
        embalagem_depois: args.p_embalagem,
      },
      error: null,
    }))
    const longa = 'a'.repeat(40)
    expect(
      await chamar(produtosEquipe.editar, amb, amb.gestao.token, {
        sku: 'limao',
        nome: 'Baly Limão',
        embalagem: longa,
      }),
    ).toMatchObject({ ok: true, dados: { embalagem_depois: longa } })
  })

  test('editar: recusa do banco vira o erro do contrato', async () => {
    const amb = montarResgate()
    const entrada = { sku: 'limao', nome: 'Baly Limão', embalagem: '2 L' }
    amb.lancar('edit_product', 'invalid_product_packaging', '22023')
    expect(await chamar(produtosEquipe.editar, amb, amb.gestao.token, entrada)).toEqual({
      ok: false,
      erro: 'embalagem_do_produto_invalida',
    })
    amb.lancar('edit_product', 'invalid_product_name', '22023')
    expect(await chamar(produtosEquipe.editar, amb, amb.gestao.token, entrada)).toEqual({
      ok: false,
      erro: 'nome_do_produto_invalido',
    })
    amb.lancar('edit_product', 'product_not_found', 'P0002')
    expect(await chamar(produtosEquipe.editar, amb, amb.gestao.token, { ...entrada, sku: 'nada' })).toEqual({
      ok: false,
      erro: 'sku_inexistente',
    })
  })

  test('ativar e desativar mandam o booleano certo', async () => {
    const amb = montarResgate()
    amb.responder('set_product_active', (args) => ({
      data: { ok: true, sku: args.p_sku, ativo: args.p_ativo },
      error: null,
    }))
    expect(await chamar(produtosEquipe.desativar, amb, amb.gestao.token, { sku: 'limao' })).toEqual({
      ok: true,
      dados: { sku: 'limao', ativo: false },
    })
    expect(await chamar(produtosEquipe.ativar, amb, amb.gestao.token, { sku: 'limao' })).toEqual({
      ok: true,
      dados: { sku: 'limao', ativo: true },
    })
  })

  test('listar e historico (auditor e gestão)', async () => {
    const amb = montarResgate()
    const produto = {
      sku: 'trad',
      nome: 'Tradicional',
      embalagem: '1 L',
      pontos: 1,
      acelerador: false,
      ativo: true,
      qtd_alerta: 20,
      ordem: 1,
      imagem_url: null,
      pontos_alterados: { em: '2026-10-26T12:00:00.000Z', por: '[teste] Auditor' },
    }
    amb.responder('catalog_staff_list', () => ({ data: [produto], error: null }))
    amb.responder('product_points_history_list', () => ({
      data: [{ pontos_antes: 1, pontos_depois: 2, por: null, em: '2026-10-26T12:00:00.000Z' }],
      error: null,
    }))
    expect(await chamar(produtosEquipe.listar, amb, amb.auditor.token, {})).toEqual({ ok: true, dados: [produto] })
    const h = await chamar(produtosEquipe.historico, amb, amb.gestao.token, { sku: 'trad' })
    expect(h).toEqual({
      ok: true,
      dados: [{ pontos_antes: 1, pontos_depois: 2, por: null, em: '2026-10-26T12:00:00.000Z' }],
    })
  })
})

describe('prêmios (G5 a G7 e apagar)', () => {
  test('criar nasce inativo e devolve o id; logística não cria', async () => {
    const amb = montarResgate()
    amb.responder('create_reward', () => ({ data: { ok: true, id: 9, ativo: false, repetido: false }, error: null }))
    const entrada = {
      nome: 'Garrafa',
      faixa_pontos: 30,
      modelo: 'Inox 500 ml',
      valor_mercado: 19.9,
      estoque_inicial: 5,
    }
    expect(await chamar(premios.criar, amb, amb.auditor.token, entrada)).toEqual({
      ok: true,
      dados: { id: 9, ativo: false, repetido: false },
    })
    expect(amb.chamadasDe('create_reward')[0]?.args).toMatchObject({
      p_nome: 'Garrafa',
      p_faixa_pontos: 30,
      p_modelo: 'Inox 500 ml',
      p_valor_mercado: 19.9,
      p_estoque_inicial: 5,
      p_ordem: 0,
    })
    expect(await chamar(premios.criar, amb, amb.logistica.token, entrada)).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('P-130: criar com idem → p_idem; o mesmo idem devolve o mesmo prêmio (repetido); sem idem, gera', async () => {
    const amb = montarResgate()
    amb.responder('create_reward', (args) => ({
      data: { ok: true, id: 9, ativo: false, repetido: args.p_idem === IDEM },
      error: null,
    }))
    const entrada = {
      nome: 'Garrafa',
      faixa_pontos: 30,
      modelo: 'Inox 500 ml',
      valor_mercado: 19.9,
      estoque_inicial: 5,
    }
    expect(await chamar(premios.criar, amb, amb.auditor.token, { ...entrada, idem: IDEM })).toEqual({
      ok: true,
      dados: { id: 9, ativo: false, repetido: true },
    })
    expect(amb.chamadasDe('create_reward')[0]?.args.p_idem).toBe(IDEM)
    expect(await chamar(premios.criar, amb, amb.auditor.token, entrada)).toMatchObject({
      ok: true,
      dados: { repetido: false },
    })
    expect(String(amb.chamadasDe('create_reward')[1]?.args.p_idem)).toMatch(UUID)
  })

  test('P-130: criar com o mesmo idem e outros dados → idem_reutilizado', async () => {
    const amb = montarResgate()
    amb.lancar('create_reward', 'idem_reutilizado')
    const entrada = { nome: 'Outro', faixa_pontos: 40, modelo: 'Inox 500 ml', valor_mercado: 19.9, estoque_inicial: 5 }
    expect(await chamar(premios.criar, amb, amb.auditor.token, { ...entrada, idem: IDEM })).toEqual({
      ok: false,
      erro: 'idem_reutilizado',
    })
  })

  test('editar: nulo = não muda; sem nenhum campo → entrada_invalida; faixa com resgate → premio_com_resgate', async () => {
    const amb = montarResgate()
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9 })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    amb.lancar('update_reward', 'reward_in_use')
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, faixa_pontos: 40 })).toEqual({
      ok: false,
      erro: 'premio_com_resgate',
    })
    expect(amb.chamadasDe('update_reward')[0]?.args).toMatchObject({
      p_id: 9,
      p_nome: null,
      p_faixa_pontos: 40,
      p_modelo: null,
      p_valor_mercado: null,
      p_ordem: null,
    })
  })

  test('ativar e desativar; S-09: ativar devolve a concessão retroativa (concedidos e restantes do lote)', async () => {
    const amb = montarResgate()
    amb.responder('set_reward_active', (args) => ({
      data: {
        ok: true,
        id: args.p_id,
        ativo: args.p_ativo,
        retroativos: args.p_ativo === true ? { concedidos: 500, restantes: 12 } : { concedidos: 0, restantes: 0 },
      },
      error: null,
    }))
    expect(await chamar(premios.ativar, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: true,
      dados: { id: 9, ativo: true, retroativos: { concedidos: 500, restantes: 12 } },
    })
    expect(await chamar(premios.desativar, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: true,
      dados: { id: 9, ativo: false, retroativos: { concedidos: 0, restantes: 0 } },
    })
  })

  test('S-09: faixa ativa não muda de pontos (reward_active → faixa_ativa)', async () => {
    const amb = montarResgate()
    amb.lancar('update_reward', 'reward_active')
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, faixa_pontos: 40 })).toEqual({
      ok: false,
      erro: 'faixa_ativa',
    })
  })

  test('S07-P10: apagar prêmio com resgate → premio_com_resgate; nunca usado → apagado', async () => {
    const amb = montarResgate()
    amb.lancar('delete_reward', 'reward_in_use')
    expect(await chamar(premios.apagar, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'premio_com_resgate',
    })
    amb.responder('delete_reward', () => ({ data: { ok: true, id: 10, apagado: true }, error: null }))
    expect(await chamar(premios.apagar, amb, amb.auditor.token, { id: 10 })).toEqual({
      ok: true,
      dados: { id: 10, apagado: true },
    })
  })

  test('prêmio inexistente → premio_indisponivel', async () => {
    const amb = montarResgate()
    amb.lancar('set_reward_active', 'reward_not_found', 'P0002')
    expect(await chamar(premios.ativar, amb, amb.auditor.token, { id: 99 })).toEqual({
      ok: false,
      erro: 'premio_indisponivel',
    })
  })
})

describe('faixas-adm (S-09, 04/11): faixas só pelo administrador', () => {
  const entradaCriar = {
    nome: 'Garrafa',
    faixa_pontos: 30,
    modelo: 'Inox 500 ml',
    valor_mercado: 19.9,
    estoque_inicial: 5,
  }
  const cinco: readonly (readonly [string, (amb: Amb, token: string) => Promise<unknown>])[] = [
    ['create_reward', (amb, token) => chamar(premios.criar, amb, token, entradaCriar)],
    ['update_reward', (amb, token) => chamar(premios.editar, amb, token, { id: 9, nome: 'Outro nome' })],
    ['set_reward_active', (amb, token) => chamar(premios.ativar, amb, token, { id: 9 })],
    ['set_reward_active', (amb, token) => chamar(premios.desativar, amb, token, { id: 9 })],
    ['delete_reward', (amb, token) => chamar(premios.apagar, amb, token, { id: 9 })],
  ]

  test('logística e leitura: sem_permissao nos cinco, sem chegar ao banco', async () => {
    const amb = montarResgate()
    for (const [funcao, servico] of cinco) {
      for (const conta of [amb.logistica, amb.leitura]) {
        expect(await servico(amb, conta.token)).toEqual({ ok: false, erro: 'sem_permissao' })
      }
      expect(amb.chamadasDe(funcao)).toHaveLength(0)
    }
  })

  test('gestão (24/11, gestao_administra_e_teto_300): chega ao banco nos cinco, que confere em private.eh_adm', async () => {
    const amb = montarResgate()
    for (const [funcao, servico] of cinco) {
      amb.lancar(funcao, 'forbidden', '42501')
      await servico(amb, amb.gestao.token)
      expect(amb.chamadasDe(funcao).length, funcao).toBeGreaterThan(0)
    }
  })

  test('auditor sem a marca: o banco recusa (private.eh_adm → forbidden) e o serviço devolve sem_permissao', async () => {
    const amb = montarResgate()
    for (const [funcao, servico] of cinco) {
      amb.lancar(funcao, 'forbidden', '42501')
      expect(await servico(amb, amb.auditor.token)).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(amb.chamadasDe('set_reward_active')).toHaveLength(2)
  })

  test('nome ou modelo de faixa com brinde concedido: faixa_com_brindes (recusa devolvida pelo banco)', async () => {
    const amb = montarResgate()
    amb.responder('update_reward', () => ({ data: { ok: false, motivo: 'faixa_com_brindes' }, error: null }))
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, modelo: 'Outro modelo' })).toEqual({
      ok: false,
      erro: 'faixa_com_brindes',
    })
    expect(amb.chamadasDe('update_reward')[0]?.args).toMatchObject({ p_id: 9, p_nome: null, p_modelo: 'Outro modelo' })
  })
})

describe('brindes_especificacao: descrição da faixa', () => {
  test('a descrição vai normalizada (CRLF → LF, sem espaços nas pontas); os outros campos ficam nulos', async () => {
    const amb = montarResgate()
    amb.responder('update_reward', () => ({ data: { ok: true, id: 9 }, error: null }))
    const r = await chamar(premios.editar, amb, amb.auditor.token, {
      id: 9,
      descricao: '  01 FD Baly Limão 2 L\r\n+ 01 Energito \n',
    })
    expect(r).toEqual({ ok: true, dados: { id: 9 } })
    expect(amb.chamadasDe('update_reward')[0]?.args).toMatchObject({
      p_id: 9,
      p_nome: null,
      p_modelo: null,
      p_descricao: '01 FD Baly Limão 2 L\n+ 01 Energito',
    })
  })

  test('sem descrição na entrada, o parâmetro novo nem vai (funciona também no banco ainda sem a migração)', async () => {
    const amb = montarResgate()
    amb.responder('update_reward', () => ({ data: { ok: true, id: 9 }, error: null }))
    await chamar(premios.editar, amb, amb.auditor.token, { id: 9, nome: 'Outro nome' })
    expect(amb.chamadasDe('update_reward')[0]?.args).not.toHaveProperty('p_descricao')
  })

  test('vazio tira a descrição (vai como texto vazio, o banco grava nulo)', async () => {
    const amb = montarResgate()
    amb.responder('update_reward', () => ({ data: { ok: true, id: 9 }, error: null }))
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, descricao: ' \n ' })).toEqual({
      ok: true,
      dados: { id: 9 },
    })
    expect(amb.chamadasDe('update_reward')[0]?.args).toMatchObject({ p_descricao: '' })
  })

  test('HTML, controle ou mais de 600 caracteres: descricao_invalida no campo, sem chegar ao banco', async () => {
    const amb = montarResgate()
    amb.responder('update_reward', () => ({ data: { ok: true, id: 9 }, error: null }))
    for (const descricao of ['<b>Kit</b>', 'Kit > tudo', 'Kit\tBaly', 'a'.repeat(601), 'Kit\u0085Baly', 42]) {
      expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, descricao })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { descricao: 'descricao_invalida' },
      })
    }
    expect(amb.chamadasDe('update_reward')).toHaveLength(0)
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, descricao: 'é'.repeat(600) })).toEqual({
      ok: true,
      dados: { id: 9 },
    })
    expect(amb.chamadasDe('update_reward')).toHaveLength(1)
  })

  test('o banco também recusa (reward_description_invalid → descricao_invalida); não-administrador: sem_permissao', async () => {
    const amb = montarResgate()
    amb.lancar('update_reward', 'reward_description_invalid', '22023')
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, descricao: 'Kit' })).toEqual({
      ok: false,
      erro: 'descricao_invalida',
    })
    amb.lancar('update_reward', 'forbidden', '42501')
    expect(await chamar(premios.editar, amb, amb.auditor.token, { id: 9, descricao: 'Kit' })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(await chamar(premios.editar, amb, amb.gestao.token, { id: 9, descricao: 'Kit' })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })
})
