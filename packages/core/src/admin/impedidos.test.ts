import { describe, expect, test } from 'vitest'
import { cursorDoId } from '../conta/avisos.ts'
import { completarCpf } from '../cripto/cpf.ts'
import { contexto, montarResgate } from '../resgate/dubles.fixture.ts'
import { admin } from './index.ts'

type Amb = ReturnType<typeof montarResgate>

function chamar<S>(
  servico: (deps: Amb['deps'], c: { entrada: unknown; token: string; ctx: ReturnType<typeof contexto> }) => S,
  amb: Amb,
  token: string,
  entrada: unknown,
) {
  return servico(amb.deps, { entrada, token, ctx: contexto() })
}

/** CPF sintético com DV certo (S-09: só dado sintético). */
const CPF = completarCpf('123456789')
const CPF_FORMATADO = `${CPF.slice(0, 3)}.${CPF.slice(3, 6)}.${CPF.slice(6, 9)}-${CPF.slice(9)}`

describe('admin impedidos listar (S-09): só o administrador; CPF mascarado; nunca o HMAC', () => {
  test('lista com a sessão como p_actor, mascarado, motivo e quem incluiu; o cursor sai opaco; acesso registrado', async () => {
    const amb = montarResgate()
    amb.responder('impedidos_list', () => ({
      data: {
        itens: [
          {
            id: 12,
            cpf: '***.456.789-**',
            motivo: 'funcionário da Baly informado',
            origem: 'painel',
            criado_em: '2026-11-04T15:00:00+00:00',
            criado_por: 'Ada Administradora',
            cpf_hash: 'f'.repeat(64),
          },
          { id: 3, cpf: null, motivo: null, origem: 'baly', criado_em: '2026-10-20T10:00:00+00:00', criado_por: null },
        ],
        proximo: 3,
      },
      error: null,
    }))
    const r = await chamar(admin.impedidosListar, amb, amb.auditor.token, { limite: 2 })
    expect(r).toEqual({
      ok: true,
      dados: {
        itens: [
          {
            id: 12,
            cpf: '***.456.789-**',
            motivo: 'funcionário da Baly informado',
            origem: 'painel',
            criado_em: '2026-11-04T15:00:00+00:00',
            criado_por: 'Ada Administradora',
          },
          // Carga antiga (sem o mascarado): sai toda mascarada.
          {
            id: 3,
            cpf: '***.***.***-**',
            motivo: null,
            origem: 'baly',
            criado_em: '2026-10-20T10:00:00+00:00',
            criado_por: null,
          },
        ],
        proximo_cursor: cursorDoId(3),
      },
    })
    expect(JSON.stringify(r)).not.toContain('f'.repeat(64))
    const [chamada] = amb.chamadasDe('impedidos_list')
    expect(chamada?.args).toEqual({
      p_actor: amb.auditor.uid,
      p_session_id: amb.auditor.sid,
      p_cursor: null,
      p_limite: 2,
    })
    expect(amb.acessos).toEqual(['admin.impedidosListar'])
  })

  test('auditor sem a marca de administrador: o banco recusa (forbidden) → sem_permissao', async () => {
    const amb = montarResgate()
    amb.lancar('impedidos_list', 'forbidden', '42501')
    expect(await chamar(admin.impedidosListar, amb, amb.auditor.token, {})).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('logística, leitura e participante nem chegam ao banco (auditor ou gestão, aal2)', async () => {
    const amb = montarResgate()
    for (const conta of [amb.logistica, amb.leitura]) {
      expect(await chamar(admin.impedidosListar, amb, conta.token, {})).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(await chamar(admin.impedidosListar, amb, amb.participante.token, {})).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
    expect(amb.chamadasDe('impedidos_list')).toHaveLength(0)
  })

  test('gestão (24/11, gestao_administra_e_teto_300): chega ao banco, que confere em private.eh_adm', async () => {
    const amb = montarResgate()
    amb.lancar('impedidos_list', 'forbidden', '42501')
    await chamar(admin.impedidosListar, amb, amb.gestao.token, {})
    expect(amb.chamadasDe('impedidos_list')).toHaveLength(1)
  })
})

describe('admin impedidos adicionar (S-09): CPF validado no servidor; ao banco só o HMAC e o mascarado', () => {
  test('caminho feliz: HMAC do CPF normalizado e o mascarado; o CPF inteiro nunca vai ao banco nem volta', async () => {
    const amb = montarResgate()
    amb.responder('impedido_add', () => ({ data: { ok: true, id: 21, ja_cadastrado: true }, error: null }))
    const r = await chamar(admin.impedidoAdicionar, amb, amb.auditor.token, {
      cpf: CPF_FORMATADO,
      motivo: 'funcionário da Baly informado',
    })
    expect(r).toEqual({ ok: true, dados: { id: 21, ja_cadastrado: true } })
    const args = amb.chamadasDe('impedido_add')[0]?.args ?? {}
    expect(args).toEqual({
      p_actor: amb.auditor.uid,
      p_session_id: amb.auditor.sid,
      p_cpf_hash: amb.cripto.hmacCpf(CPF),
      p_cpf_mascarado: `***.${CPF.slice(3, 6)}.${CPF.slice(6, 9)}-**`,
      p_motivo: 'funcionário da Baly informado',
    })
    for (const valor of [CPF, CPF_FORMATADO]) {
      expect(JSON.stringify(amb.chamadas)).not.toContain(valor)
      expect(JSON.stringify(r)).not.toContain(valor)
    }
    expect(amb.acessos).toEqual(['admin.impedidoAdicionar'])
  })

  test('CPF com DV errado → entrada_invalida com cpf_invalido; motivo curto → motivo_obrigatorio; nada roda', async () => {
    const amb = montarResgate()
    const ruim = `${CPF.slice(0, 10)}${String((Number(CPF.slice(10)) + 1) % 10)}`
    expect(
      await chamar(admin.impedidoAdicionar, amb, amb.auditor.token, { cpf: ruim, motivo: 'motivo bem longo' }),
    ).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { cpf: 'cpf_invalido' },
    })
    expect(await chamar(admin.impedidoAdicionar, amb, amb.auditor.token, { cpf: CPF, motivo: 'curto' })).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { motivo: 'motivo_obrigatorio' },
    })
    expect(amb.chamadasDe('impedido_add')).toHaveLength(0)
  })

  test('CPF já na lista → cpf_ja_impedido; sem a marca de administrador → sem_permissao', async () => {
    const amb = montarResgate()
    amb.lancar('impedido_add', 'cpf_already_impeded')
    expect(
      await chamar(admin.impedidoAdicionar, amb, amb.auditor.token, { cpf: CPF, motivo: 'motivo bem longo' }),
    ).toEqual({
      ok: false,
      erro: 'cpf_ja_impedido',
    })
    amb.lancar('impedido_add', 'forbidden', '42501')
    expect(
      await chamar(admin.impedidoAdicionar, amb, amb.auditor.token, { cpf: CPF, motivo: 'motivo bem longo' }),
    ).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })
})

describe('admin impedidos remover (S-09)', () => {
  test('remove pelo id; registro inexistente → impedido_nao_encontrado', async () => {
    const amb = montarResgate()
    amb.responder('impedido_remove', (a) => ({ data: { ok: true, id: a.p_id }, error: null }))
    expect(await chamar(admin.impedidoRemover, amb, amb.auditor.token, { id: 21 })).toEqual({
      ok: true,
      dados: { id: 21 },
    })
    expect(amb.chamadasDe('impedido_remove')[0]?.args).toEqual({
      p_actor: amb.auditor.uid,
      p_session_id: amb.auditor.sid,
      p_id: 21,
    })
    amb.lancar('impedido_remove', 'impeded_not_found', 'P0002')
    expect(await chamar(admin.impedidoRemover, amb, amb.auditor.token, { id: 22 })).toEqual({
      ok: false,
      erro: 'impedido_nao_encontrado',
    })
  })

  test('o banco devolvendo outro id é defeito: erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('impedido_remove', () => ({ data: { ok: true, id: 99 }, error: null }))
    expect(await chamar(admin.impedidoRemover, amb, amb.auditor.token, { id: 21 })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })
})
