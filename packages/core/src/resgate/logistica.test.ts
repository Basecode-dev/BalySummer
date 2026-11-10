import { describe, expect, test } from 'vitest'
import { cursorDoId } from '../conta/avisos.ts'
import { contexto, ENDERECO, montarResgate } from './dubles.fixture.ts'
import { aadDoCelular } from '../cripto/celular.ts'
import { cifrarEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { logistica, participante } from './index.ts'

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

const DONO = '0f6d7a2e-5b1c-4c3d-9e8f-7a6b5c4d3e2f'

function detalhe(amb: Amb, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    id: 123,
    protocolo: 'BALY-2026-000123',
    status: 'solicitado',
    pontos: 30,
    entrega: 'casa',
    rastreio: null,
    premio: { nome: 'Garrafa', modelo: 'Inox 500 ml' },
    participante: { id: DONO, nome: 'Juliana Pereira Souza' },
    endereco_enc: cifrarEndereco(amb.cripto, DONO, esquemaEndereco.parse(ENDERECO)),
    enderecos_outras_contas: 2,
    origem: 'faixa',
    prazo_postagem_ate: '2026-11-25T12:00:00.000Z',
    atrasado: false,
    eventos: [{ status: 'solicitado', em: '2026-10-26T12:00:00.000Z', por: null }],
    cupons_aprovados: {
      itens: [
        {
          id: 77,
          protocolo: 'C-77',
          emissao: '10/2026',
          loja: { cnpj: '11222333000181', uf: 'SP', nome: null },
          pontos: 4,
          aprovado_em: '2026-10-25T10:00:00.000Z',
        },
      ],
      proximo_antes_de: 77,
    },
    ...extra,
  }
}

describe('logistica listar (L1): logística e gestão; nome abreviado; cursor opaco', () => {
  test('nome completo do banco sai abreviado ("Juliana S."); próximo cursor opaco', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_logistics', () => ({
      data: {
        itens: [
          {
            id: 5,
            protocolo: 'BALY-2026-000005',
            participante: 'Juliana Pereira Souza',
            premio: { modelo: 'Inox 500 ml' },
            em: '2026-10-26T12:00:00.000Z',
            status: 'solicitado',
            rastreio: null,
            origem: 'faixa',
            prazo_postagem_ate: '2026-11-25T12:00:00.000Z',
            atrasado: true,
          },
        ],
        proximo: 5,
      },
      error: null,
    }))
    const r = await chamar(logistica.listar, amb, amb.logistica.token, { status: 'solicitado', limite: 1 })
    expect(r).toEqual({
      ok: true,
      dados: {
        itens: [
          {
            id: 5,
            protocolo: 'BALY-2026-000005',
            participante: 'Juliana S.',
            premio: { modelo: 'Inox 500 ml' },
            em: '2026-10-26T12:00:00.000Z',
            status: 'solicitado',
            rastreio: null,
            origem: 'faixa',
            prazo_postagem_ate: '2026-11-25T12:00:00.000Z',
            atrasado: true,
            // Sem os campos novos na resposta (banco antes do `aplicar`): os padrões.
            confirmado_em: null,
            abertos_da_pessoa: 1,
          },
        ],
        proximo_cursor: cursorDoId(5),
      },
    })
    expect(amb.chamadasDe('redemptions_for_logistics')[0]?.args).toMatchObject({
      p_status: 'solicitado',
      p_protocolo: null,
      p_cursor: null,
      p_limite: 1,
    })
    expect(JSON.stringify(r)).not.toContain('Pereira')
  })

  test('o cursor volta como id; cursor adulterado → entrada_invalida', async () => {
    const amb = montarResgate()
    amb.responder('redemptions_for_logistics', () => ({ data: { itens: [], proximo: null }, error: null }))
    await chamar(logistica.listar, amb, amb.gestao.token, { cursor: cursorDoId(40) })
    expect(amb.chamadasDe('redemptions_for_logistics')[0]?.args.p_cursor).toBe(40)
    const r = await chamar(logistica.listar, amb, amb.gestao.token, { cursor: 'adulterado!' })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
  })

  test('auditor, leitura e participante → sem_permissao / mfa_obrigatorio', async () => {
    const amb = montarResgate()
    expect(await chamar(logistica.listar, amb, amb.auditor.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
    expect(await chamar(logistica.listar, amb, amb.leitura.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
    expect(await chamar(logistica.listar, amb, amb.participante.token, {})).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
    expect(amb.chamadasDe('redemptions_for_logistics')).toHaveLength(0)
  })
})

describe('logistica ver (L2): só logística; endereço decifrado só aqui; teto de 120 por hora', () => {
  test('endereço decifrado com a AAD do dono, destinatário completo, cupons com cursor', async () => {
    const amb = montarResgate()
    amb.responder('redemption_detail_logistics', () => ({ data: detalhe(amb), error: null }))
    const r = await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.destinatario).toBe('Juliana Pereira Souza')
    expect(r.dados.endereco).toEqual({ ...esquemaEndereco.parse(ENDERECO), complemento: 'Apto 12', referencia: null })
    expect(r.dados.enderecos_outras_contas).toBe(2)
    // S-09: a origem do brinde, o prazo de postagem e o atraso, para a logística.
    expect(r.dados).toMatchObject({ origem: 'faixa', prazo_postagem_ate: '2026-11-25T12:00:00.000Z', atrasado: false })
    expect(r.dados.cupons_aprovados.proximo_cursor).toBe(cursorDoId(77))
    expect(r.dados.cupons_aprovados.itens[0]).toEqual({
      protocolo: 'C-77',
      emissao: '10/2026',
      loja: { cnpj: '11222333000181', nome: null, uf: 'SP' },
      pontos: 4,
      aprovado_em: '2026-10-25T10:00:00.000Z',
    })
    // Nada interno sai: nem a cifra, nem o id do dono.
    expect(JSON.stringify(r)).not.toContain('endereco_enc')
    expect(JSON.stringify(r)).not.toContain(DONO)
    expect(amb.acessos).toEqual(['logistica.ver'])
  })

  test('resgate_celular (10/11): celular completo, referência, outros brindes da pessoa e a confirmação', async () => {
    const amb = montarResgate()
    const outros = [
      { id: 124, protocolo: 'BALY-2026-000124', modelo: 'Cooler', status: 'aprovado', prazo_postagem_ate: null },
    ]
    amb.responder('redemption_detail_logistics', () => ({
      data: detalhe(amb, {
        endereco_enc: cifrarEndereco(
          amb.cripto,
          DONO,
          esquemaEndereco.parse({ ...ENDERECO, referencia: 'Portão azul' }),
        ),
        telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(DONO)),
        confirmado_em: '2026-10-26T12:00:00.000Z',
        outros_brindes: outros,
      }),
      error: null,
    }))
    const r = await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados).toMatchObject({
      celular: '(11) 98765-4321',
      confirmado_em: '2026-10-26T12:00:00.000Z',
      outros_brindes: outros,
    })
    expect(r.dados.endereco?.referencia).toBe('Portão azul')
    expect(JSON.stringify(r)).not.toContain('telefone_enc')
  })

  test('celular: sem cifra → null; cifra que não abre → null, registrada, sem derrubar o detalhe', async () => {
    const amb = montarResgate()
    amb.responder('redemption_detail_logistics', () => ({ data: detalhe(amb), error: null }))
    expect(await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })).toMatchObject({
      ok: true,
      dados: { celular: null, outros_brindes: [] },
    })
    const deOutraConta = amb.cripto.cifrar('11987654321', aadDoCelular('outra-conta'))
    amb.responder('redemption_detail_logistics', () => ({
      data: detalhe(amb, { telefone_enc: deOutraConta }),
      error: null,
    }))
    expect(await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })).toMatchObject({
      ok: true,
      dados: { celular: null },
    })
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'telefone_enc_nao_abre' }))
    expect(JSON.stringify(amb.registros)).not.toContain('98765')
  })

  test('S-09: brinde que espera o endereço (sem cifra) → endereco nulo, sem registro de falha', async () => {
    const amb = montarResgate()
    amb.responder('redemption_detail_logistics', () => ({
      data: detalhe(amb, { status: 'aguardando_endereco', endereco_enc: null }),
      error: null,
    }))
    const r = await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })
    expect(r.ok && r.dados).toMatchObject({ status: 'aguardando_endereco', endereco: null })
    expect(amb.registros).toEqual([])
  })

  test('cifra que não abre (resgate antigo) → endereco nulo, sem derrubar o detalhe', async () => {
    const amb = montarResgate()
    amb.responder('redemption_detail_logistics', () => ({
      data: detalhe(amb, { endereco_enc: 'v1:aXY=:Y2lmcmE=:dGFn' }),
      error: null,
    }))
    const r = await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })
    expect(r.ok && r.dados.endereco).toBeNull()
  })

  test('121º endereço na hora (address_cap devolvido) → limite_excedido com aguarde_s', async () => {
    const amb = montarResgate()
    amb.responder('redemption_detail_logistics', () => ({
      data: { ok: false, motivo: 'address_cap', aguarde_s: 600 },
      error: null,
    }))
    expect(await chamar(logistica.ver, amb, amb.logistica.token, { id: 123 })).toEqual({
      ok: false,
      erro: 'limite_excedido',
      aguarde_s: 600,
    })
  })

  test('gestão, auditor e leitura não veem endereço → sem_permissao, sem chamar a função', async () => {
    const amb = montarResgate()
    for (const conta of [amb.gestao, amb.auditor, amb.leitura]) {
      expect(await chamar(logistica.ver, amb, conta.token, { id: 123 })).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(amb.chamadasDe('redemption_detail_logistics')).toHaveLength(0)
  })

  test('resgate inexistente → resgate_nao_encontrado', async () => {
    const amb = montarResgate()
    amb.lancar('redemption_detail_logistics', 'redemption_not_found', 'P0002')
    expect(await chamar(logistica.ver, amb, amb.logistica.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'resgate_nao_encontrado',
    })
  })
})

describe('logistica conferir, avancar e cancelar (L3 a L5)', () => {
  test('conferir: solicitado → aprovado', async () => {
    const amb = montarResgate()
    amb.responder('release_redemption', () => ({ data: { ok: true, id: 123, status: 'aprovado' }, error: null }))
    expect(await chamar(logistica.conferir, amb, amb.logistica.token, { id: 123 })).toEqual({
      ok: true,
      dados: { id: 123, status: 'aprovado' },
    })
    expect(amb.acessos).toEqual(['logistica.conferir'])
  })

  test.each([
    ['not_in_review', 'resgate_fora_de_conferencia'],
    ['redemption_not_found', 'resgate_nao_encontrado'],
    ['account_flagged', 'conta_sinalizada'],
    ['account_blocked', 'conta_restrita'],
  ])('conferir: %s → %s', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('release_redemption', sql)
    expect(await chamar(logistica.conferir, amb, amb.logistica.token, { id: 123 })).toEqual({
      ok: false,
      erro: contrato,
    })
  })

  test('avancar com rastreio: aprovado → separado → enviado', async () => {
    const amb = montarResgate()
    amb.responder('advance_redemption', (args) => ({
      data: { ok: true, id: 123, status: 'enviado', rastreio: args.p_rastreio },
      error: null,
    }))
    const r = await chamar(logistica.avancar, amb, amb.logistica.token, { id: 123, rastreio: ' BR123456789BR ' })
    expect(r).toEqual({ ok: true, dados: { id: 123, status: 'enviado', rastreio: 'BR123456789BR' } })
    const sem = await chamar(logistica.avancar, amb, amb.logistica.token, { id: 123 })
    expect(sem.ok).toBe(true)
    expect(amb.chamadasDe('advance_redemption')[1]?.args.p_rastreio).toBeNull()
  })

  test.each([
    ['not_released', 'resgate_em_conferencia'],
    ['redemption_final', 'resgate_final'],
    ['tracking_required', 'rastreio_obrigatorio'],
    ['redemption_not_found', 'resgate_nao_encontrado'],
    ['account_flagged', 'conta_sinalizada'],
  ])('avancar: %s → %s (P-088: conta_sinalizada também no avancar)', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('advance_redemption', sql)
    expect(await chamar(logistica.avancar, amb, amb.logistica.token, { id: 123 })).toEqual({
      ok: false,
      erro: contrato,
    })
  })

  test('rastreio fora de 3 a 60 caracteres → entrada_invalida com rastreio_obrigatorio', async () => {
    const amb = montarResgate()
    const r = await chamar(logistica.avancar, amb, amb.logistica.token, { id: 1, rastreio: 'AB' })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { rastreio: 'rastreio_obrigatorio' } })
  })

  test('cancelar com motivo de 10 a 200: pontos devolvidos', async () => {
    const amb = montarResgate()
    amb.responder('cancel_redemption', () => ({
      data: { ok: true, id: 123, status: 'cancelado', pontos_devolvidos: 30 },
      error: null,
    }))
    const motivo = 'Notas não conferem com o saldo'
    expect(await chamar(logistica.cancelar, amb, amb.logistica.token, { id: 123, motivo })).toEqual({
      ok: true,
      dados: { id: 123, status: 'cancelado', pontos_devolvidos: 30 },
    })
    expect(amb.chamadasDe('cancel_redemption')[0]?.args.p_motivo).toBe(motivo)
  })

  test.each([
    ['curto', 'x'.repeat(9)],
    ['longo', 'x'.repeat(201)],
  ])('cancelar: motivo %s → motivo_obrigatorio no campo, sem chamar o banco', async (_nome, motivo) => {
    const amb = montarResgate()
    expect(await chamar(logistica.cancelar, amb, amb.logistica.token, { id: 1, motivo })).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { motivo: 'motivo_obrigatorio' },
    })
    expect(amb.chamadasDe('cancel_redemption')).toHaveLength(0)
  })

  test('cancelar em enviado → nao_cancelavel; auditor e gestão não cancelam', async () => {
    const amb = montarResgate()
    amb.lancar('cancel_redemption', 'redemption_not_cancellable')
    const motivo = 'Cancelado pela logística'
    expect(await chamar(logistica.cancelar, amb, amb.logistica.token, { id: 1, motivo })).toEqual({
      ok: false,
      erro: 'nao_cancelavel',
    })
    for (const conta of [amb.auditor, amb.gestao]) {
      expect(await chamar(logistica.cancelar, amb, conta.token, { id: 1, motivo })).toEqual({
        ok: false,
        erro: 'sem_permissao',
      })
    }
  })

  test('gestão não confere nem avança (só logística)', async () => {
    const amb = montarResgate()
    expect(await chamar(logistica.conferir, amb, amb.gestao.token, { id: 1 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(await chamar(logistica.avancar, amb, amb.gestao.token, { id: 1 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })
})

describe('participante sinalizar (U4): só a gestão, pelo protocolo de cupom ou de resgate', () => {
  test('gestão sinaliza pelo protocolo do resgate; a função recebe p_actor da sessão', async () => {
    const amb = montarResgate()
    amb.responder('flag_participant', () => ({ data: { ok: true, situacao: 'sinalizado', novo: true }, error: null }))
    const motivo = 'Notas divergentes no resgate'
    const r = await chamar(participante.sinalizar, amb, amb.gestao.token, { protocolo: 'BALY-2026-000123', motivo })
    expect(r).toEqual({ ok: true, dados: { situacao: 'sinalizado', novo: true } })
    expect(amb.chamadasDe('flag_participant')[0]?.args).toEqual({
      p_actor: amb.gestao.uid,
      p_session_id: amb.gestao.sid,
      p_protocolo: 'BALY-2026-000123',
      p_motivo: motivo,
    })
  })

  test('pelo protocolo de um cupom; já sinalizada → idempotente', async () => {
    const amb = montarResgate()
    amb.responder('flag_participant', () => ({ data: { ok: true, situacao: 'sinalizado', novo: false }, error: null }))
    const r = await chamar(participante.sinalizar, amb, amb.gestao.token, { protocolo: 'C-77', motivo: 'x'.repeat(10) })
    expect(r).toEqual({ ok: true, dados: { situacao: 'sinalizado', novo: false } })
  })

  test.each([
    ['receipt_not_found', 'cupom_nao_encontrado'],
    ['redemption_not_found', 'resgate_nao_encontrado'],
    ['reason_required', 'motivo_obrigatorio'],
  ])('%s → %s', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('flag_participant', sql)
    const r = await chamar(participante.sinalizar, amb, amb.gestao.token, { protocolo: 'C-1', motivo: 'x'.repeat(10) })
    expect(r).toEqual({ ok: false, erro: contrato })
  })

  test('protocolo fora do formato ou motivo de 9/201 → entrada_invalida; logística e auditor → sem_permissao', async () => {
    const amb = montarResgate()
    const base = { protocolo: 'C-1', motivo: 'x'.repeat(10) }
    for (const errada of [{ protocolo: 'X-1' }, { motivo: 'x'.repeat(9) }, { motivo: 'x'.repeat(201) }]) {
      const r = await chamar(participante.sinalizar, amb, amb.gestao.token, { ...base, ...errada })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    for (const conta of [amb.logistica, amb.auditor]) {
      expect(await chamar(participante.sinalizar, amb, conta.token, base)).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(amb.chamadasDe('flag_participant')).toHaveLength(0)
  })
})
