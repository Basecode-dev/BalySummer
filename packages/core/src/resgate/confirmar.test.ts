import { describe, expect, test } from 'vitest'
import { contexto, ENDERECO, EMAIL, montarResgate, SENHA, TURNSTILE } from './dubles.fixture.ts'
import { CONFIRMACOES_POR_HORA } from './confirmar.ts'
import { aadDoCelular } from '../cripto/celular.ts'
import { decifrarEndereco, hashDoEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { resgate } from './index.ts'

/**
 * `resgate confirmar` (resgate_confirmado; regulamento 8.6.1): Turnstile `resgate`, a senha de novo, o endereço
 * informado cifrado pelo servidor (ou o do perfil, no banco) e a resposta com o e-mail só mascarado. As regras do
 * banco (só a própria concessão, só `disponivel`, uma vez, prazo da confirmação, e-mail na fila) estão no pgTAP 031.
 */
const CONFIRMADO = {
  ok: true,
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'solicitado',
  confirmado_em: '2026-11-05T15:00:00.000Z',
  prazo_postagem_ate: '2026-12-05T15:00:00.000Z',
  endereco_salvo: false,
}

/** Sintético (DDD 11): obrigatório desde a resgate_celular (10/11). */
const CELULAR = '11987654321'

function confirmar(amb: ReturnType<typeof montarResgate>, extra: Record<string, unknown> = {}, token?: string | null) {
  return resgate.confirmar(amb.deps, {
    entrada: { id: 41, senha: SENHA, turnstile: TURNSTILE, celular: CELULAR, ...extra },
    token: token === undefined ? amb.participante.token : token,
    ctx: contexto(),
  })
}

describe('resgate confirmar (resgate_confirmado)', () => {
  test('com o endereço do perfil: só o id e a sessão vão ao banco; volta o protocolo, o prazo e o e-mail mascarado', async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: CONFIRMADO, error: null }))
    const r = await confirmar(amb)
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 41,
        protocolo: 'BALY-2026-000041',
        status: 'solicitado',
        confirmado_em: '2026-11-05T15:00:00.000Z',
        prazo_postagem_ate: '2026-12-05T15:00:00.000Z',
        endereco_salvo: false,
        email: 'a***@teste.local',
      },
    })
    const [chamada] = amb.chamadasDe('confirm_redemption')
    expect(chamada?.args).toEqual({
      p_user_id: amb.participante.uid,
      p_session_id: amb.participante.sid,
      p_id: 41,
      p_endereco_enc: null,
      p_endereco_hash: null,
      p_salvar_no_perfil: false,
      p_telefone_enc: expect.stringMatching(/^v1:/) as string,
      p_uf: 'SP',
    })
    expect(JSON.stringify(r)).not.toContain(EMAIL)
    expect(amb.acessos).toEqual(['resgate.confirmar'])
  })

  test('com outro endereço: cifra com a AAD do dono e o HMAC do servidor, e ele vira o do perfil (decisão de 05/11)', async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: { ...CONFIRMADO, endereco_salvo: true }, error: null }))
    const r = await confirmar(amb, { endereco: ENDERECO })
    expect(r).toMatchObject({ ok: true, dados: { endereco_salvo: true } })
    const args = amb.chamadasDe('confirm_redemption')[0]?.args ?? {}
    const endereco = esquemaEndereco.parse(ENDERECO)
    expect(decifrarEndereco(amb.cripto, amb.participante.uid, String(args.p_endereco_enc))).toEqual({
      ...endereco,
      referencia: null,
    })
    expect(args.p_endereco_hash).toBe(hashDoEndereco(amb.sinais, endereco))
    expect(args.p_salvar_no_perfil).toBe(true)
    for (const pedaco of ['Paulista', '1578', 'Apto 12', '01310100']) expect(JSON.stringify(r)).not.toContain(pedaco)
  })

  test('celular (10/11): cifrado com a AAD do perfil, com a UF do DDD; o número nunca vai em claro nem volta', async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: CONFIRMADO, error: null }))
    const r = await confirmar(amb, { celular: '(21) 98765-4321' })
    expect(r.ok).toBe(true)
    const args = amb.chamadasDe('confirm_redemption')[0]?.args ?? {}
    expect(amb.cripto.decifrar(String(args.p_telefone_enc), aadDoCelular(amb.participante.uid))).toBe('21987654321')
    expect(args.p_uf).toBe('RJ')
    expect(JSON.stringify(args)).not.toContain('21987654321')
    expect(JSON.stringify(r)).not.toContain('98765')
  })

  test('celular obrigatório: sem ele, fora do formato ou com DDD que não existe → celular_invalido, sem banco', async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: CONFIRMADO, error: null }))
    const semCelular = await resgate.confirmar(amb.deps, {
      entrada: { id: 41, senha: SENHA, turnstile: TURNSTILE },
      token: amb.participante.token,
      ctx: contexto(),
    })
    expect(semCelular).toMatchObject({ ok: false, erro: 'entrada_invalida', campos: { celular: 'celular_invalido' } })
    for (const celular of ['1198765432', '11887654321', '20987654321', '']) {
      expect(await confirmar(amb, { celular })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
        campos: { celular: 'celular_invalido' },
      })
    }
    expect(amb.chamadasDe('confirm_redemption')).toHaveLength(0)
  })

  test('o Turnstile pedido é o da ação resgate; sem ele, nada roda (nem a senha)', async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: CONFIRMADO, error: null }))
    await confirmar(amb)
    expect(amb.deps.turnstile).toHaveBeenCalledWith(expect.objectContaining({ acao: 'resgate' }))
    const sem = montarResgate()
    const r = await resgate.confirmar(sem.deps, {
      entrada: { id: 41, senha: SENHA, celular: CELULAR },
      token: sem.participante.token,
      ctx: contexto(),
    })
    expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(sem.signIns).toHaveLength(0)
    expect(sem.chamadasDe('confirm_redemption')).toHaveLength(0)
  })

  test('senha errada → senha_incorreta e nada é confirmado; a senha não vaza', async () => {
    const amb = montarResgate()
    const r = await confirmar(amb, { senha: 'senhaRoubada999' })
    expect(r).toEqual({ ok: false, erro: 'senha_incorreta' })
    expect(amb.chamadasDe('confirm_redemption')).toHaveLength(0)
    expect(JSON.stringify([r, amb.registros, amb.chamadas])).not.toContain('senhaRoubada999')
  })

  test('do cliente nunca vêm user_id, status, prazo, cifra nem a escolha de salvar no perfil', async () => {
    const amb = montarResgate()
    for (const extra of [
      { user_id: amb.gestao.uid },
      { status: 'solicitado' },
      { prazo_postagem_ate: '2027-01-01' },
      { endereco_enc: 'v1:a:b:c' },
      { id: '41' },
      { id: -1 },
    ]) {
      expect(await confirmar(amb, extra)).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    // A escolha saiu (o endereço informado sempre vira o do perfil): o campo, vindo de quem for, é recusado.
    for (const salvar of [true, false]) {
      expect(await confirmar(amb, { endereco: ENDERECO, salvar_no_perfil: salvar })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(amb.chamadasDe('confirm_redemption')).toHaveLength(0)
  })

  test.each([
    ['redemption_not_found', 'P0002', 'resgate_nao_encontrado'],
    ['redemption_already_confirmed', 'P0001', 'resgate_ja_confirmado'],
    ['redemption_not_available', 'P0001', 'resgate_indisponivel'],
    ['address_required', '22023', 'endereco_incompleto'],
    ['account_blocked', '42501', 'conta_restrita'],
    // P-247: conta sinalizada e modo instabilidade também param a confirmação, com o texto certo na tela.
    ['account_flagged', '42501', 'conta_restrita'],
    ['service_paused', 'P0001', 'servico_pausado'],
    ['not_authenticated', '28000', 'sessao_encerrada'],
    ['canceling statement due to lock timeout', '55P03', 'tente_novamente'],
  ])('%s → %s', async (sql, codigo, contrato) => {
    const amb = montarResgate()
    amb.lancar('confirm_redemption', sql, codigo)
    expect(await confirmar(amb)).toEqual({ ok: false, erro: contrato })
  })

  test(`limite de ${String(CONFIRMACOES_POR_HORA)} confirmações por hora, com o HMAC do usuário`, async () => {
    const amb = montarResgate()
    amb.responder('confirm_redemption', () => ({ data: CONFIRMADO, error: null }))
    const respostas = []
    for (let i = 0; i <= CONFIRMACOES_POR_HORA; i++) respostas.push(await confirmar(amb))
    expect(respostas.slice(0, CONFIRMACOES_POR_HORA).every((r) => r.ok)).toBe(true)
    expect(respostas[CONFIRMACOES_POR_HORA]).toMatchObject({ ok: false, erro: 'limite_excedido' })
    const chaves = new Set(amb.chamadasDe('rate_hit_srv').map((c) => String(c.args.p_chave)))
    expect(chaves).toEqual(new Set([amb.sinais.chave('confirmar_resgate', amb.participante.uid)]))
  })

  test('sem token → nao_autenticado', async () => {
    const amb = montarResgate()
    expect(await confirmar(amb, {}, null)).toEqual({ ok: false, erro: 'nao_autenticado' })
  })
})
