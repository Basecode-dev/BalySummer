import { describe, expect, test } from 'vitest'
import { cursorDoId } from '../conta/avisos.ts'
import { aadDoCelular } from '../cripto/celular.ts'
import { contexto, ENDERECO, montarResgate } from './dubles.fixture.ts'
import { cifrarEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { conferencia } from './index.ts'

/**
 * Conferência dos pedidos de resgate pelo auditor (auditoria_resgates, 10/11): só auditor; o nome sai abreviado na
 * lista e completo no pedido; endereço e celular decifrados só no `ver`; o CPF mascarado; as recusas do banco
 * mapeadas. As regras (estado, conflito, travas, teto de endereços) estão no pgTAP 038.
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

/** O dono do CPF cifrado do dublê da moderação (a AAD do CPF é o id do perfil). */
const DONO = '9b1e8c52-4f3a-4d6e-8a7b-1c2d3e4f5a6b'
const CPF = '52998224725'

function pedido(amb: Amb, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    id: 41,
    protocolo: 'BALY-2026-000041',
    status: 'solicitado',
    pontos: 30,
    confirmado_em: '2026-11-01T12:00:00.000Z',
    prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
    atrasado: false,
    premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
    participante: {
      id: DONO,
      nome: 'Juliana Pereira Souza',
      cpf_enc: null,
      situacao: 'ativo',
      email: 'juliana@teste.local',
      conta_dias: 12,
      acumulado: 45,
      cupons_aprovados: 6,
    },
    endereco_enc: cifrarEndereco(amb.cripto, DONO, esquemaEndereco.parse({ ...ENDERECO, referencia: 'Portão azul' })),
    telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(DONO)),
    enderecos_outras_contas: 0,
    outros_brindes: [],
    ...extra,
  }
}

describe('conferencia listar: auditor, gestão e logística; do mais antigo; nome abreviado', () => {
  test('a fila com o nome abreviado, o prazo, os brindes da pessoa e o cursor opaco', async () => {
    const amb = montarResgate()
    const item = {
      id: 41,
      protocolo: 'BALY-2026-000041',
      participante: 'Juliana Pereira Souza',
      situacao: 'ativo',
      premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
      pontos: 30,
      confirmado_em: '2026-11-01T12:00:00.000Z',
      prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
      atrasado: false,
      abertos_da_pessoa: 2,
    }
    amb.responder('redemptions_for_review', () => ({ data: { itens: [item], proximo: 41 }, error: null }))
    const r = await chamar(conferencia.listar, amb, amb.auditor.token, { limite: 1 })
    expect(r).toEqual({
      ok: true,
      dados: { itens: [{ ...item, participante: 'Juliana S.' }], proximo_cursor: cursorDoId(41) },
    })
    expect(amb.chamadasDe('redemptions_for_review')[0]?.args).toMatchObject({ p_cursor: null, p_limite: 1 })
  })

  test('gestao_audita (12/11): a gestão lista como o auditor', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_review', () => ({ data: { itens: [], proximo: null }, error: null }))
    expect(await chamar(conferencia.listar, amb, amb.gestao.token, {})).toEqual({
      ok: true,
      dados: { itens: [], proximo_cursor: null },
    })
  })

  test('S-20 (26/11): a logística lista como o auditor', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_review', () => ({ data: { itens: [], proximo: null }, error: null }))
    expect(await chamar(conferencia.listar, amb, amb.logistica.token, {})).toEqual({
      ok: true,
      dados: { itens: [], proximo_cursor: null },
    })
  })

  test('leitura e participante não listam', async () => {
    const amb = montarResgate()
    for (const conta of [amb.leitura, amb.participante]) {
      expect(await chamar(conferencia.listar, amb, conta.token, {})).toMatchObject({ ok: false })
    }
    expect(amb.chamadasDe('redemptions_for_review')).toHaveLength(0)
  })
})

describe('conferencia ver: o pedido, decifrado só aqui', () => {
  test('nome completo, CPF completo (para a NF-e do envio, 04/12), e-mail, celular, endereço com a referência; nada cifrado sai', async () => {
    const amb = montarResgate()
    amb.responder('redemption_review_detail', () => ({
      data: pedido(amb, {
        participante: { ...pedido(amb).participante, cpf_enc: amb.cripto.cifrar(CPF, `profiles.cpf_enc:${DONO}`) },
      }),
      error: null,
    }))
    const r = await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.participante).toEqual({
      nome: 'Juliana Pereira Souza',
      cpf: '529.982.247-25',
      email: 'juliana@teste.local',
      celular: '(11) 98765-4321',
      situacao: 'ativo',
      conta_dias: 12,
      acumulado: 45,
      cupons_aprovados: 6,
    })
    expect(r.dados.endereco).toMatchObject({ logradouro: 'Avenida Paulista', referencia: 'Portão azul' })
    expect(r.dados.dados_atualizados_em).toBeNull()
    expect(JSON.stringify(r)).not.toMatch(/_enc|98765432|9b1e8c52/)
    expect(amb.acessos).toEqual(['conferencia.ver'])
  })

  test('S-11: o titular trocou o endereço ou o celular depois da confirmação → dados_atualizados_em, o sinal da tela', async () => {
    const amb = montarResgate()
    amb.responder('redemption_review_detail', () => ({
      data: pedido(amb, { dados_atualizados_em: '2026-11-13T13:01:00.000Z' }),
      error: null,
    }))
    expect(await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })).toMatchObject({
      ok: true,
      dados: { dados_atualizados_em: '2026-11-13T13:01:00.000Z' },
    })
    amb.responder('redemption_review_detail', () => ({ data: pedido(amb, { dados_atualizados_em: 12 }), error: null }))
    expect(await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })

  test('cifra que não abre: endereço e celular nulos, registrados, sem derrubar o pedido', async () => {
    const amb = montarResgate()
    amb.responder('redemption_review_detail', () => ({
      data: pedido(amb, { endereco_enc: 'v1:aXY=:Y2lmcmE=:dGFn', telefone_enc: 'v1:aXY=:Y2lmcmE=:dGFn' }),
      error: null,
    }))
    const r = await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })
    expect(r).toMatchObject({ ok: true, dados: { endereco: null, participante: { celular: null } } })
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'endereco_nao_decifrado' }))
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'telefone_enc_nao_abre' }))
  })

  test.each([
    [{ ok: false, motivo: 'conflict_of_interest' }, 'conflito_interesse'],
    [{ ok: false, motivo: 'address_cap', aguarde_s: 60 }, 'limite_excedido'],
  ])('recusa devolvida %j → %s', async (data, codigo) => {
    const amb = montarResgate()
    amb.responder('redemption_review_detail', () => ({ data, error: null }))
    expect(await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })).toMatchObject({ ok: false, erro: codigo })
  })

  test.each([
    ['not_in_review', 'P0001', 'resgate_fora_de_conferencia'],
    ['redemption_not_found', 'P0002', 'resgate_nao_encontrado'],
  ])('%s → %s', async (sql, codigo, contrato) => {
    const amb = montarResgate()
    amb.lancar('redemption_review_detail', sql, codigo)
    expect(await chamar(conferencia.ver, amb, amb.auditor.token, { id: 41 })).toEqual({ ok: false, erro: contrato })
  })
})

describe('conferencia confirmar, devolver e cancelar: auditor, gestão e logística', () => {
  test('confirmar: solicitado → aprovado (vai para a logística)', async () => {
    const amb = montarResgate()
    amb.responder('release_redemption', () => ({ data: { ok: true, id: 41, status: 'aprovado' }, error: null }))
    expect(await chamar(conferencia.confirmar, amb, amb.auditor.token, { id: 41 })).toEqual({
      ok: true,
      dados: { id: 41, status: 'aprovado' },
    })
    expect(amb.acessos).toEqual(['conferencia.confirmar'])
  })

  test.each([
    ['not_in_review', 'resgate_fora_de_conferencia'],
    ['redemption_not_found', 'resgate_nao_encontrado'],
    ['account_flagged', 'conta_sinalizada'],
    ['account_blocked', 'conta_restrita'],
    // S-11: o titular trocou o endereço ou o celular depois da última abertura de quem confirma: abrir de novo.
    ['redemption_changed', 'resgate_alterado'],
  ])('confirmar: %s → %s', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('release_redemption', sql)
    expect(await chamar(conferencia.confirmar, amb, amb.auditor.token, { id: 41 })).toEqual({
      ok: false,
      erro: contrato,
    })
  })

  test('devolver: o texto (espaços normalizados) vai ao banco; curto, longo ou sem texto → motivo_obrigatorio', async () => {
    const amb = montarResgate()
    amb.responder('return_redemption', () => ({ data: { ok: true, id: 41, status: 'disponivel' }, error: null }))
    expect(
      await chamar(conferencia.devolver, amb, amb.auditor.token, {
        id: 41,
        texto: '  O CEP não   bate com a cidade. ',
      }),
    ).toEqual({ ok: true, dados: { id: 41, status: 'disponivel' } })
    expect(amb.chamadasDe('return_redemption')[0]?.args).toMatchObject({
      p_id: 41,
      p_texto: 'O CEP não bate com a cidade.',
    })
    for (const texto of ['curto', 'x'.repeat(401), undefined]) {
      expect(await chamar(conferencia.devolver, amb, amb.auditor.token, { id: 41, texto })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
        campos: { texto: 'motivo_obrigatorio' },
      })
    }
    expect(amb.chamadasDe('return_redemption')).toHaveLength(1)
  })

  test('cancelar: com motivo; o banco decide se ainda dá', async () => {
    const amb = montarResgate()
    amb.responder('cancel_redemption', () => ({
      data: { ok: true, id: 41, status: 'cancelado', pontos_devolvidos: 0 },
      error: null,
    }))
    expect(
      await chamar(conferencia.cancelar, amb, amb.auditor.token, { id: 41, motivo: 'suspeita de fraude no cadastro' }),
    ).toEqual({ ok: true, dados: { id: 41, status: 'cancelado', pontos_devolvidos: 0 } })
    amb.lancar('cancel_redemption', 'redemption_not_cancellable')
    expect(
      await chamar(conferencia.cancelar, amb, amb.auditor.token, { id: 41, motivo: 'suspeita de fraude no cadastro' }),
    ).toEqual({ ok: false, erro: 'nao_cancelavel' })
  })

  test('gestao_audita (12/11): a gestão confirma como o auditor', async () => {
    const amb = montarResgate()
    amb.responder('release_redemption', () => ({ data: { ok: true, id: 41, status: 'aprovado' }, error: null }))
    expect(await chamar(conferencia.confirmar, amb, amb.gestao.token, { id: 41 })).toEqual({
      ok: true,
      dados: { id: 41, status: 'aprovado' },
    })
  })

  test('S-20 (26/11): a logística confirma, devolve e cancela como o auditor', async () => {
    const amb = montarResgate()
    amb.responder('release_redemption', () => ({ data: { ok: true, id: 41, status: 'aprovado' }, error: null }))
    amb.responder('return_redemption', () => ({ data: { ok: true, id: 41, status: 'disponivel' }, error: null }))
    amb.responder('cancel_redemption', () => ({
      data: { ok: true, id: 41, status: 'cancelado', pontos_devolvidos: 0 },
      error: null,
    }))
    const token = amb.logistica.token
    expect(await chamar(conferencia.confirmar, amb, token, { id: 41 })).toEqual({
      ok: true,
      dados: { id: 41, status: 'aprovado' },
    })
    expect(
      await chamar(conferencia.devolver, amb, token, { id: 41, texto: 'O CEP não bate com a cidade.' }),
    ).toMatchObject({
      ok: true,
    })
    expect(
      await chamar(conferencia.cancelar, amb, token, { id: 41, motivo: 'suspeita de fraude no cadastro' }),
    ).toMatchObject({
      ok: true,
    })
  })

  test('a leitura não confirma, não devolve e não cancela pela conferência', async () => {
    const amb = montarResgate()
    for (const conta of [amb.leitura]) {
      expect(await chamar(conferencia.confirmar, amb, conta.token, { id: 41 })).toEqual({
        ok: false,
        erro: 'sem_permissao',
      })
      expect(
        await chamar(conferencia.devolver, amb, conta.token, { id: 41, texto: 'O CEP não bate com a cidade.' }),
      ).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(amb.chamadasDe('release_redemption')).toHaveLength(0)
    expect(amb.chamadasDe('return_redemption')).toHaveLength(0)
  })
})
