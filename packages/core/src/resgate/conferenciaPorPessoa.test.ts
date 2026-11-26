import { describe, expect, test } from 'vitest'
import { cursorDoId } from '../conta/avisos.ts'
import { aadDoCelular } from '../cripto/celular.ts'
import { contexto, ENDERECO, montarResgate } from './dubles.fixture.ts'
import { cifrarEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { conferencia } from './index.ts'

/**
 * S-21 (P-346, 26/11): "Auditar resgates" por pessoa. A fila com uma linha por pessoa (o nome abreviado); o grupo
 * (os brindes da pessoa em conferência no mesmo endereço) com o endereço, o celular e o CPF mascarado decifrados só
 * aqui; confirmar e devolver o grupo de uma vez. As regras (dono, situação, endereço, D30, conflito, um aviso só)
 * estão no pgTAP 053.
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

const DONO = '9b1e8c52-4f3a-4d6e-8a7b-1c2d3e4f5a6b'
const CPF = '52998224725'

const brinde = (id: number, pontos: number) => ({
  id,
  protocolo: `BALY-2026-0000${String(id)}`,
  status: 'solicitado',
  pontos,
  premio: { nome: '01 ioiô BALY', modelo: 'Ioiô Baly' },
  confirmado_em: '2026-11-01T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
  atrasado: false,
  dados_atualizados_em: null,
})

function grupo(amb: Amb, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    id: 41,
    participante: {
      id: DONO,
      nome: 'Juliana Pereira Souza',
      cpf_enc: amb.cripto.cifrar(CPF, `profiles.cpf_enc:${DONO}`),
      situacao: 'ativo',
      email: 'juliana@teste.local',
      conta_dias: 12,
      acumulado: 200,
      cupons_aprovados: 60,
    },
    endereco_enc: cifrarEndereco(amb.cripto, DONO, esquemaEndereco.parse({ ...ENDERECO, referencia: 'Portão azul' })),
    telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(DONO)),
    enderecos_outras_contas: 0,
    brindes: [brinde(41, 30), brinde(57, 45), brinde(63, 200)],
    outros_brindes: [
      { id: 12, protocolo: 'BALY-2026-000012', modelo: 'Ioiô Baly', status: 'enviado', prazo_postagem_ate: null },
    ],
    ...extra,
  }
}

describe('conferencia pessoas: uma linha por pessoa', () => {
  test('a pessoa com os brindes, o nome abreviado e o cursor opaco', async () => {
    const amb = montarResgate()
    const item = {
      id: 41,
      participante: 'Juliana Pereira Souza',
      situacao: 'ativo',
      brindes: [
        { id: 41, protocolo: 'BALY-2026-000041', pontos: 30, premio: { nome: '01 ioiô BALY', modelo: 'Ioiô Baly' } },
        { id: 57, protocolo: 'BALY-2026-000057', pontos: 45, premio: { nome: 'Fardo', modelo: 'Fardo Baly' } },
      ],
      confirmado_em: '2026-11-01T12:00:00.000Z',
      prazo_postagem_ate: '2026-12-01T12:00:00.000Z',
      atrasado: false,
      abertos_da_pessoa: 3,
    }
    amb.responder('redemptions_for_review_by_person', () => ({ data: { itens: [item], proximo: 41 }, error: null }))
    const r = await chamar(conferencia.pessoas, amb, amb.logistica.token, { limite: 1 })
    expect(r).toEqual({
      ok: true,
      dados: { itens: [{ ...item, participante: 'Juliana S.' }], proximo_cursor: cursorDoId(41) },
    })
    expect(amb.chamadasDe('redemptions_for_review_by_person')[0]?.args).toMatchObject({ p_cursor: null, p_limite: 1 })
  })

  test('auditor e gestão listam; leitura e participante, não', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_review_by_person', () => ({ data: { itens: [], proximo: null }, error: null }))
    for (const conta of [amb.auditor, amb.gestao]) {
      expect(await chamar(conferencia.pessoas, amb, conta.token, {})).toMatchObject({ ok: true })
    }
    const antes = amb.chamadasDe('redemptions_for_review_by_person').length
    for (const conta of [amb.leitura, amb.participante]) {
      expect(await chamar(conferencia.pessoas, amb, conta.token, {})).toMatchObject({ ok: false })
    }
    expect(amb.chamadasDe('redemptions_for_review_by_person')).toHaveLength(antes)
  })

  test('linha sem brinde (resposta fora do contrato) → erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_review_by_person', () => ({
      data: {
        itens: [
          {
            id: 41,
            participante: 'X',
            situacao: 'ativo',
            brindes: [],
            confirmado_em: null,
            prazo_postagem_ate: null,
            atrasado: false,
            abertos_da_pessoa: 0,
          },
        ],
        proximo: null,
      },
      error: null,
    }))
    expect(await chamar(conferencia.pessoas, amb, amb.auditor.token, {})).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

describe('conferencia verPessoa: o grupo, decifrado só aqui', () => {
  test('nome completo, CPF mascarado, celular, endereço e os brindes do grupo; nada cifrado sai', async () => {
    const amb = montarResgate()
    amb.responder('redemption_review_person', () => ({ data: grupo(amb), error: null }))
    const r = await chamar(conferencia.verPessoa, amb, amb.logistica.token, { id: 57 })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.participante).toEqual({
      nome: 'Juliana Pereira Souza',
      cpf: '***.982.247-**',
      email: 'juliana@teste.local',
      celular: '(11) 98765-4321',
      situacao: 'ativo',
      conta_dias: 12,
      acumulado: 200,
      cupons_aprovados: 60,
    })
    expect(r.dados.endereco).toMatchObject({ logradouro: 'Avenida Paulista', referencia: 'Portão azul' })
    expect(r.dados.brindes.map((b) => b.id)).toEqual([41, 57, 63])
    expect(r.dados.outros_brindes).toHaveLength(1)
    expect(JSON.stringify(r)).not.toMatch(/_enc|98765432|9b1e8c52|52998224725/)
    expect(amb.chamadasDe('redemption_review_person')[0]?.args).toMatchObject({ p_id: 57 })
    expect(amb.acessos).toEqual(['conferencia.verPessoa'])
  })

  test('cifra que não abre: endereço e celular nulos, registrados, sem derrubar o grupo', async () => {
    const amb = montarResgate()
    const outro = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
    amb.responder('redemption_review_person', () => ({
      data: grupo(amb, {
        endereco_enc: cifrarEndereco(amb.cripto, outro, esquemaEndereco.parse(ENDERECO)),
        telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(outro)),
      }),
      error: null,
    }))
    const r = await chamar(conferencia.verPessoa, amb, amb.auditor.token, { id: 41 })
    expect(r).toMatchObject({ ok: true, dados: { endereco: null, participante: { celular: null } } })
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'endereco_nao_decifrado' }))
  })

  test.each([
    ['not_in_review', 'resgate_fora_de_conferencia'],
    ['redemption_not_found', 'resgate_nao_encontrado'],
  ])('recusa do banco %s → %s', async (motivo, erro) => {
    const amb = montarResgate()
    amb.lancar('redemption_review_person', motivo)
    expect(await chamar(conferencia.verPessoa, amb, amb.auditor.token, { id: 41 })).toEqual({ ok: false, erro })
  })

  test('conflito de interesse e teto de endereços devolvidos pelo banco', async () => {
    const amb = montarResgate()
    amb.responder('redemption_review_person', () => ({
      data: { ok: false, motivo: 'conflict_of_interest' },
      error: null,
    }))
    expect(await chamar(conferencia.verPessoa, amb, amb.auditor.token, { id: 41 })).toEqual({
      ok: false,
      erro: 'conflito_interesse',
    })
    amb.responder('redemption_review_person', () => ({
      data: { ok: false, motivo: 'address_cap', aguarde_s: 600 },
      error: null,
    }))
    expect(await chamar(conferencia.verPessoa, amb, amb.auditor.token, { id: 41 })).toMatchObject({ ok: false })
  })
})

describe('conferencia confirmarTodos e devolverTodos: o grupo de uma vez', () => {
  test('confirmar: os ids vão ao banco; volta a lista ordenada e o status', async () => {
    const amb = montarResgate()
    amb.responder('release_redemptions', () => ({
      data: { ok: true, ids: [41, 57, 63], status: 'aprovado' },
      error: null,
    }))
    expect(await chamar(conferencia.confirmarTodos, amb, amb.logistica.token, { ids: [63, 41, 57] })).toEqual({
      ok: true,
      dados: { ids: [41, 57, 63], status: 'aprovado' },
    })
    expect(amb.chamadasDe('release_redemptions')[0]?.args).toMatchObject({ p_ids: [63, 41, 57] })
  })

  test.each([
    ['redemptions_not_grouped', 'pedidos_nao_agrupados'],
    ['redemption_changed', 'resgate_alterado'],
    ['not_in_review', 'resgate_fora_de_conferencia'],
  ])('recusa do banco ao confirmar %s → %s', async (motivo, erro) => {
    const amb = montarResgate()
    amb.lancar('release_redemptions', motivo)
    expect(await chamar(conferencia.confirmarTodos, amb, amb.auditor.token, { ids: [41, 57] })).toEqual({
      ok: false,
      erro,
    })
  })

  test.each([
    ['nenhum', []],
    ['repetido', [41, 41]],
    ['mais de 20', Array.from({ length: 21 }, (_, i) => i + 1)],
    ['id inválido', [0]],
  ])('ids %s → entrada_invalida, sem chamar o banco', async (_caso, ids) => {
    const amb = montarResgate()
    expect(await chamar(conferencia.confirmarTodos, amb, amb.auditor.token, { ids })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(
      await chamar(conferencia.devolverTodos, amb, amb.auditor.token, { ids, texto: 'O CEP não bate.' }),
    ).toMatchObject({ ok: false })
    expect(amb.chamadasDe('release_redemptions')).toHaveLength(0)
    expect(amb.chamadasDe('return_redemptions')).toHaveLength(0)
  })

  test('devolver: o texto (espaços normalizados) e os ids vão ao banco; curto → motivo_obrigatorio', async () => {
    const amb = montarResgate()
    amb.responder('return_redemptions', () => ({
      data: { ok: true, ids: [41, 57], status: 'disponivel' },
      error: null,
    }))
    expect(
      await chamar(conferencia.devolverTodos, amb, amb.gestao.token, {
        ids: [57, 41],
        texto: '  O CEP   não bate com a cidade. ',
      }),
    ).toEqual({ ok: true, dados: { ids: [41, 57], status: 'disponivel' } })
    expect(amb.chamadasDe('return_redemptions')[0]?.args).toMatchObject({
      p_ids: [57, 41],
      p_texto: 'O CEP não bate com a cidade.',
    })
    expect(await chamar(conferencia.devolverTodos, amb, amb.gestao.token, { ids: [41], texto: 'curto' })).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { texto: 'motivo_obrigatorio' },
    })
  })

  test('a leitura não confirma nem devolve', async () => {
    const amb = montarResgate()
    expect(await chamar(conferencia.confirmarTodos, amb, amb.leitura.token, { ids: [41] })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(
      await chamar(conferencia.devolverTodos, amb, amb.leitura.token, {
        ids: [41],
        texto: 'O CEP não bate com a cidade.',
      }),
    ).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('conta sinalizada depois do pedido (account_flagged) → conta_sinalizada para a equipe', async () => {
    const amb = montarResgate()
    amb.lancar('release_redemptions', 'account_flagged', '42501')
    expect(await chamar(conferencia.confirmarTodos, amb, amb.auditor.token, { ids: [41, 57] })).toEqual({
      ok: false,
      erro: 'conta_sinalizada',
    })
  })

  test('conflito de interesse devolvido pelo banco → conflito_interesse', async () => {
    const amb = montarResgate()
    amb.responder('release_redemptions', () => ({ data: { ok: false, motivo: 'conflict_of_interest' }, error: null }))
    expect(await chamar(conferencia.confirmarTodos, amb, amb.auditor.token, { ids: [41] })).toEqual({
      ok: false,
      erro: 'conflito_interesse',
    })
  })
})
