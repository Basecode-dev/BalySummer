import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { gerarChave } from '../nfce/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { codigoDoErroSql, codigoDoMotivoSql } from '../nucleo/mapaSql.ts'
import { ehCodigoErro } from '../nucleo/mensagens.ts'
import type { Contexto } from '../nucleo/servico.ts'
import { argsDe, dublesDoCupom, excecaoSql, okSql, recusaSql, TOKEN } from './dubles.fixture.ts'
import { corrigirCupom, enviarCupom, reenviarCupom } from './index.ts'

const CTX: Contexto = { ip: criarIpConfiavel('203.0.113.9'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-y' }

const CHAVE = gerarChave()
const FOTO = randomUUID()
const IDEM = randomUUID()
const ENVIO = { chave: CHAVE, fotos: [FOTO], itens: [{ sku: 'pipoca_doce', qtd: 2 }], idem: IDEM }
const REENVIO = { protocolo: 'C-123', fotos: [FOTO], idem: IDEM }

/** O que a `submit_receipt` (e a função de reenvio) devolve, com campos internos que nunca podem sair do serviço. */
const RESPOSTA_DO_BANCO = okSql({
  ok: true,
  id: 123,
  pontos: 14,
  status: 'em_analise',
  prazo_ate: '2026-10-28T13:00:00.5+00:00',
  risk_score: 70,
  signals: [{ codigo: 'conta_sinalizada', peso: 40 }],
  sinais: ['conta_sinalizada'],
  pagina_obrigatoria: true,
  pagina_motivos: ['risco_alto'],
  user_id: randomUUID(),
  path: 'x/y.jpg',
  reenvio_de: 99,
})

const SAIDA_DO_CONTRATO = {
  id: 123,
  protocolo: 'C-123',
  pontos: 14,
  status: 'em_analise',
  prazo_ate: '2026-10-28T13:00:00.500Z',
}

function cenario(resposta = RESPOSTA_DO_BANCO) {
  return dublesDoCupom({ submit_receipt: resposta, resubmit_receipt: resposta, correct_receipt: resposta })
}

describe('enviarCupom (cupom enviar)', () => {
  test('caminho feliz: sessão → acesso → submit_receipt; os pontos vêm do banco', async () => {
    const { deps, ordem, rpc, usuario, sessao } = cenario()
    const digitada = CHAVE.toLowerCase().replace(/(.{4})/g, '$1 ')
    const r = await enviarCupom(deps, { entrada: { ...ENVIO, chave: digitada }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: SAIDA_DO_CONTRATO })
    expect(ordem).toEqual(['sessao', 'acesso:cupom.enviar', 'sql:submit_receipt'])
    expect(argsDe(rpc, 'submit_receipt')).toEqual({
      p_access_key: CHAVE,
      p_items: [{ sku: 'pipoca_doce', qtd: 2 }],
      p_foto_ids: [FOTO],
      p_idem: IDEM,
      p_user_id: usuario,
      p_session_id: sessao,
    })
  })

  test('S04-07: a saída tem só os campos do K13 (sem score, sinais, página obrigatória, caminho ou URL)', async () => {
    const { deps } = cenario()
    const r = await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.dados).sort()).toEqual(['id', 'pontos', 'prazo_ate', 'protocolo', 'status'])
    const texto = JSON.stringify(r)
    for (const termo of ['risk', 'sinais', 'signals', 'pagina', 'conta_sinalizada', 'user_id', '.jpg', 'reenvio_de']) {
      expect(texto).not.toContain(termo)
    }
  })

  test('S04-06: o idem segue como veio (minúsculo): o banco devolve o mesmo cupom para o mesmo idem', async () => {
    const { deps, rpc } = cenario()
    await enviarCupom(deps, { entrada: { ...ENVIO, idem: IDEM.toUpperCase() }, token: TOKEN, ctx: CTX })
    expect(argsDe(rpc, 'submit_receipt').p_idem).toBe(IDEM)
  })

  test('S04-V3: o envio não chama o Turnstile; o limite diário fica no banco (sem consumirLimite)', async () => {
    const { deps } = cenario()
    await enviarCupom(deps, { entrada: { ...ENVIO, turnstile: 'x' }, token: TOKEN, ctx: CTX })
    await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })
    expect(deps.turnstile).not.toHaveBeenCalled()
    expect(deps.consumirLimite).not.toHaveBeenCalled()
  })

  test('S04-V4: registro de acesso uma vez por envio, inclusive recusado pelo banco, com rota sem parâmetros', async () => {
    const { deps } = cenario(excecaoSql('daily_limit'))
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_diario',
    })
    expect(deps.registrarAcesso).toHaveBeenCalledTimes(1)
    expect(deps.registrarAcesso).toHaveBeenCalledWith(expect.objectContaining({}), CTX, 'cupom.enviar')
  })

  test('S04-V4: entrada inválida não chega à sessão nem ao registro de acesso', async () => {
    const { deps, ordem } = cenario()
    await enviarCupom(deps, { entrada: { ...ENVIO, itens: [] }, token: TOKEN, ctx: CTX })
    expect(deps.registrarAcesso).not.toHaveBeenCalled()
    expect(ordem).toEqual([])
  })

  test('registro de acesso falhou (Marco Civil) → tente_novamente, sem chamar o banco', async () => {
    const { deps, rpc } = cenario()
    deps.registrarAcesso.mockResolvedValueOnce(false)
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('chave fora do formato → chave_formato, sem chamar o banco', async () => {
    const { deps, rpc } = cenario()
    expect(await enviarCupom(deps, { entrada: { ...ENVIO, chave: '123' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'chave_formato',
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('S04-V1: entrada inválida → entrada_invalida, sem chamar o banco', async () => {
    const { deps, rpc, ordem } = cenario()
    const invalidas: unknown[] = [
      {
        ...ENVIO,
        itens: [
          { sku: 'pipoca_doce', qtd: 1 },
          { sku: 'pipoca_doce', qtd: 2 },
        ],
      }, // SKU repetido
      { ...ENVIO, itens: [{ sku: 'pipoca_doce', qtd: 0 }] },
      { ...ENVIO, itens: [{ sku: 'pipoca_doce', qtd: 100 }] },
      { ...ENVIO, itens: [{ sku: 'pipoca_doce', qtd: 1.5 }] },
      { ...ENVIO, itens: [{ sku: 'pipoca_doce', qtd: '2' }] },
      { ...ENVIO, itens: [{ sku: 'Pipoca', qtd: 1 }] },
      { ...ENVIO, itens: [] },
      { ...ENVIO, itens: Array.from({ length: 51 }, (_, i) => ({ sku: `sku_${String(i)}`, qtd: 1 })) },
      { ...ENVIO, fotos: [] },
      { ...ENVIO, fotos: [FOTO, FOTO] }, // repetida
      { ...ENVIO, fotos: [randomUUID(), randomUUID(), randomUUID(), randomUUID()] }, // demais
      { ...ENVIO, fotos: ['nao-e-uuid'] },
      { ...ENVIO, idem: 'nao-e-uuid' },
      { ...ENVIO, idem: undefined },
      { chave: CHAVE, fotos: [FOTO], itens: ENVIO.itens },
      null,
      'texto',
    ]
    for (const entrada of invalidas) {
      expect(await enviarCupom(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(ordem).toEqual([])
  })

  test('nunca vem do cliente: pontos, teto, status, score, sinais, página, user_id, URL, caminho, data', async () => {
    const { deps, rpc } = cenario()
    const proibidos: Record<string, unknown>[] = [
      { pontos: 999 },
      { teto: 1000 },
      { status: 'aprovado' },
      { risk_score: 0 },
      { sinais: [] },
      { pagina_obrigatoria: false },
      { amostra: false },
      { user_id: randomUUID() },
      { p_user_id: randomUUID() },
      { qr_url: 'https://evil.test' },
      { qr_versao: 3 },
      { url: 'https://evil.test' },
      { path: 'x/y.jpg' },
      { caminho: 'x/y.jpg' },
      { prazo_ate: '2030-01-01T00:00:00Z' },
      { ip: '1.2.3.4' },
      { aparelho: 'outro' },
    ]
    for (const extra of proibidos) {
      const r = await enviarCupom(deps, { entrada: { ...ENVIO, ...extra }, token: TOKEN, ctx: CTX })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    for (const item of [{ pontos: 50 }, { pontos_unit: 50 }, { nome: 'x' }]) {
      const entrada = { ...ENVIO, itens: [{ sku: 'pipoca_doce', qtd: 1, ...item }] }
      expect(await enviarCupom(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  test('recusa devolvida key_already_used → chave_ja_usada', async () => {
    const { deps } = cenario(recusaSql('key_already_used'))
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'chave_ja_usada',
    })
  })

  test.each([
    ['daily_limit', 'limite_diario'],
    ['account_blocked', 'conta_restrita'],
    ['account_flagged', 'conta_restrita'],
    ['photo_invalid', 'foto_invalida'],
    ['items_invalid', 'itens_invalidos'],
    ['product_inactive', 'produto_inativo'],
    ['service_paused', 'servico_pausado'],
    ['key_invalid_dv', 'chave_dv'],
    ['key_invalid_cnpj', 'chave_cnpj_dv'],
    ['key_invalid_tpemis', 'chave_tpemis'],
    ['key_invalid_number', 'chave_numero'],
    ['key_out_of_period', 'chave_fora_periodo'],
    ['key_future_month', 'chave_futura'],
    ['key_already_used', 'chave_ja_usada'],
    ['idempotency_required', 'entrada_invalida'],
    ['points_mismatch', 'erro_interno'],
  ])('S04-V2: %s do banco (lançado ou devolvido) → %s', async (sql, contrato) => {
    for (const resposta of [excecaoSql(sql), recusaSql(sql)]) {
      const { deps } = cenario(resposta)
      expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: contrato })
    }
  })

  test.each([
    ['cadastro_encerrado', 'cadastro_encerrado'],
    ['limite_campanha', 'limite_campanha'],
  ])('S-09: recusa devolvida %s (regulamento 12.6 e 6.6) → %s', async (sql, contrato) => {
    const { deps } = cenario(recusaSql(sql))
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: contrato })
  })

  test('limite diário devolvido com aguarde_s → limite_diario com aguarde_s', async () => {
    const { deps } = cenario(okSql({ ok: false, motivo: 'daily_limit', aguarde_s: 3600 }))
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_diario',
      aguarde_s: 3600,
    })
  })

  test('points_mismatch (invariante dos pontos, AC-28) fica registrado como falha interna, sem dado do banco', async () => {
    const { deps } = cenario(excecaoSql('points_mismatch'))
    await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })
    expect(deps.falhou).toHaveBeenCalledWith({
      servico: 'cupom.enviar',
      etapa: 'execucao',
      detalhe: 'sqlstate P0001 points_mismatch',
    })
  })

  test('lock_timeout (55P03) → tente_novamente', async () => {
    const { deps } = cenario(excecaoSql('canceling statement due to lock timeout', '55P03'))
    expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
  })

  test('o participante nunca recebe conta_sinalizada, nem se o banco a devolver (§4.5)', async () => {
    const { deps } = cenario(excecaoSql('account_flagged'))
    const r = await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'conta_restrita' })
  })

  test('S04-V2: código SQL desconhecido ou resposta fora do formato → erro_interno', async () => {
    for (const resposta of [
      excecaoSql('motivo_que_nao_existe'),
      recusaSql('outro_motivo'),
      okSql({ ok: true, id: '123', pontos: 14, prazo_ate: '2026-10-28T13:00:00Z' }),
      okSql({ ok: true, id: 123, pontos: -1, prazo_ate: '2026-10-28T13:00:00Z' }),
      okSql({ ok: true, id: 123, pontos: 14, prazo_ate: 'amanhã' }),
      okSql(null),
    ]) {
      const { deps } = cenario(resposta)
      expect(await enviarCupom(deps, { entrada: ENVIO, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: 'erro_interno',
      })
    }
  })
})

describe('reenviarCupom (cupom reenviar): pelo protocolo, só foto nova', () => {
  test('S04-04: protocolo C-123 → a função de reenvio recebe o id e as fotos; nada de chave, itens ou pontos', async () => {
    const { deps, ordem, rpc, usuario, sessao } = cenario()
    const r = await reenviarCupom(deps, { entrada: REENVIO, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: SAIDA_DO_CONTRATO })
    expect(ordem).toEqual(['sessao', 'acesso:cupom.reenviar', 'sql:resubmit_receipt'])
    expect(argsDe(rpc, 'resubmit_receipt')).toEqual({
      p_receipt_id: 123,
      p_foto_ids: [FOTO],
      p_idem: IDEM,
      p_user_id: usuario,
      p_session_id: sessao,
    })
  })

  test('protocolo aceito como "C-123", "123" ou 123', async () => {
    for (const protocolo of ['C-123', '123', 123]) {
      const { deps, rpc } = cenario()
      await reenviarCupom(deps, { entrada: { ...REENVIO, protocolo }, token: TOKEN, ctx: CTX })
      expect(argsDe(rpc, 'resubmit_receipt').p_receipt_id).toBe(123)
    }
  })

  test('S04-A8 e S04-V1: chave ou itens no reenvio, protocolo inválido → entrada_invalida, sem banco', async () => {
    const { deps, rpc, ordem } = cenario()
    const invalidas: unknown[] = [
      { ...REENVIO, chave: CHAVE },
      { ...REENVIO, itens: [{ sku: 'pipoca_doce', qtd: 1 }] },
      { ...REENVIO, pontos: 10 },
      { ...REENVIO, protocolo: 0 },
      { ...REENVIO, protocolo: -1 },
      { ...REENVIO, protocolo: 1.5 },
      { ...REENVIO, protocolo: 'C-0' },
      { ...REENVIO, protocolo: 'X-12' },
      { ...REENVIO, protocolo: '12a' },
      { ...REENVIO, protocolo: '' },
      { ...REENVIO, protocolo: '9'.repeat(20) },
      { ...REENVIO, fotos: [FOTO, FOTO] },
      { ...REENVIO, fotos: [] },
      { ...REENVIO, idem: 'x' },
      { protocolo: 'C-123', fotos: [FOTO] },
    ]
    for (const entrada of invalidas) {
      expect(await reenviarCupom(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(ordem).toEqual([])
  })

  test.each([
    ['resend_not_allowed', 'reenvio_nao_permitido'],
    ['resend_same_photo', 'reenvio_mesma_foto'],
    ['receipt_not_found', 'cupom_nao_encontrado'],
    ['daily_limit', 'limite_diario'],
    ['photo_invalid', 'foto_invalida'],
    ['account_blocked', 'conta_restrita'],
    ['service_paused', 'servico_pausado'],
  ])('S04-05/S04-A8: %s → %s (lançado ou devolvido)', async (sql, contrato) => {
    for (const resposta of [excecaoSql(sql), recusaSql(sql)]) {
      const { deps } = cenario(resposta)
      expect(await reenviarCupom(deps, { entrada: REENVIO, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: contrato,
      })
    }
  })

  test('S04-V3 e S04-V4: sem Turnstile; acesso registrado uma vez, inclusive recusado', async () => {
    const { deps } = cenario(excecaoSql('resend_not_allowed'))
    await reenviarCupom(deps, { entrada: REENVIO, token: TOKEN, ctx: CTX })
    expect(deps.turnstile).not.toHaveBeenCalled()
    expect(deps.registrarAcesso).toHaveBeenCalledTimes(1)
    expect(deps.registrarAcesso).toHaveBeenCalledWith(expect.objectContaining({}), CTX, 'cupom.reenviar')
  })
})

describe('corrigirCupom (cupom corrigir, S-14): o cupom devolvido, pelo protocolo, com itens e foto nova opcional', () => {
  const CORRECAO = { protocolo: 'C-123', itens: [{ sku: 'pipoca_doce', qtd: 3 }], fotos: [] as string[], idem: IDEM }

  test('protocolo → id; itens só com SKU e quantidade; sem foto nova, lista vazia; a sessão na função', async () => {
    const { deps, ordem, rpc, usuario, sessao } = cenario()
    const r = await corrigirCupom(deps, { entrada: CORRECAO, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: SAIDA_DO_CONTRATO })
    expect(ordem).toEqual(['sessao', 'acesso:cupom.corrigir', 'sql:correct_receipt'])
    expect(argsDe(rpc, 'correct_receipt')).toEqual({
      p_id: 123,
      p_items: [{ sku: 'pipoca_doce', qtd: 3 }],
      p_foto_ids: [],
      p_idem: IDEM,
      p_user_id: usuario,
      p_session_id: sessao,
    })
    expect(deps.turnstile).not.toHaveBeenCalled()
  })

  test('com foto nova, o foto_id vai em minúsculas', async () => {
    const { deps, rpc } = cenario()
    await corrigirCupom(deps, { entrada: { ...CORRECAO, fotos: [FOTO.toUpperCase()] }, token: TOKEN, ctx: CTX })
    expect(argsDe(rpc, 'correct_receipt').p_foto_ids).toEqual([FOTO])
  })

  test('chave, pontos, status, protocolo inválido, itens vazios ou repetidos → entrada_invalida, sem banco', async () => {
    const { deps, rpc, ordem } = cenario()
    const invalidas: unknown[] = [
      { ...CORRECAO, chave: CHAVE },
      { ...CORRECAO, pontos: 10 },
      { ...CORRECAO, status: 'em_analise' },
      { ...CORRECAO, protocolo: 'C-0' },
      { ...CORRECAO, itens: [] },
      { ...CORRECAO, itens: [{ sku: 'pipoca_doce', qtd: 0 }] },
      {
        ...CORRECAO,
        itens: [
          { sku: 'pipoca_doce', qtd: 1 },
          { sku: 'pipoca_doce', qtd: 2 },
        ],
      },
      { ...CORRECAO, itens: [{ sku: 'pipoca_doce', qtd: 1, pontos_unit: 9 }] },
      { ...CORRECAO, fotos: [FOTO, FOTO] },
      { ...CORRECAO, idem: 'x' },
      { protocolo: 'C-123', itens: CORRECAO.itens, idem: IDEM },
    ]
    for (const entrada of invalidas) {
      expect(await corrigirCupom(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
    expect(ordem).toEqual([])
  })

  test.each([
    ['correction_not_allowed', 'correcao_nao_permitida'],
    ['receipt_not_found', 'cupom_nao_encontrado'],
    ['cadastro_encerrado', 'cadastro_encerrado'],
    ['items_invalid', 'itens_invalidos'],
    ['product_inactive', 'produto_inativo'],
    ['photo_invalid', 'foto_invalida'],
    ['account_blocked', 'conta_restrita'],
  ])('%s → %s (lançado ou devolvido)', async (sql, contrato) => {
    for (const resposta of [excecaoSql(sql), recusaSql(sql)]) {
      const { deps } = cenario(resposta)
      expect(await corrigirCupom(deps, { entrada: CORRECAO, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: contrato,
      })
    }
  })
})

describe('S04-V2: códigos da S-04 no mapa e nas mensagens', () => {
  test.each([
    ['daily_limit', 'limite_diario'],
    ['account_blocked', 'conta_restrita'],
    ['photo_invalid', 'foto_invalida'],
    ['items_invalid', 'itens_invalidos'],
    ['product_inactive', 'produto_inativo'],
    ['resend_not_allowed', 'reenvio_nao_permitido'],
    ['resend_same_photo', 'reenvio_mesma_foto'],
    ['receipt_not_found', 'cupom_nao_encontrado'],
    ['key_already_used', 'chave_ja_usada'],
    ['cadastro_encerrado', 'cadastro_encerrado'],
    ['limite_campanha', 'limite_campanha'],
  ])('%s → %s, com texto em mensagens', (sql, contrato) => {
    expect(codigoDoMotivoSql(sql)).toBe(contrato)
    expect(ehCodigoErro(contrato)).toBe(true)
  })

  test('55P03 → tente_novamente; desconhecido → erro_interno', () => {
    expect(codigoDoErroSql({ code: '55P03', message: 'lock timeout' })).toBe('tente_novamente')
    expect(codigoDoMotivoSql('resend_aumento')).toBe('erro_interno')
  })
})
