import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { criarRegistroDeAcesso } from '../nucleo/contadores.ts'
import { contexto, ENDERECO, EMAIL, montarResgate, SENHA, TURNSTILE } from './dubles.fixture.ts'
import { decifrarEndereco, hashDoEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { resgate } from './index.ts'

const RESPOSTA_REDEEM = {
  ok: true,
  id: 123,
  protocolo: 'BALY-2026-000123',
  status: 'solicitado',
  pontos: 30,
  repetido: false,
  eventos: [{ status: 'solicitado', em: '2026-10-26T12:00:00.000Z' }],
  saldo_apos: 30,
}

function entrada(extra: Record<string, unknown> = {}) {
  return { premio_id: 3, idem: randomUUID(), endereco: ENDERECO, senha: SENHA, turnstile: TURNSTILE, ...extra }
}

function pedir(amb: ReturnType<typeof montarResgate>, dados: Record<string, unknown>, token?: string | null) {
  return resgate.pedir(amb.deps, {
    entrada: dados,
    token: token === undefined ? amb.participante.token : token,
    ctx: contexto(),
  })
}

describe('resgate pedir (P4): Turnstile, senha de novo, endereço cifrado pelo servidor, redeem', () => {
  test('caminho feliz: P4 com o e-mail mascarado; o redeem recebe a cifra e o HMAC do servidor', async () => {
    const amb = montarResgate()
    amb.responder('redeem', () => ({ data: RESPOSTA_REDEEM, error: null }))
    const dados = entrada()
    const r = await pedir(amb, dados)
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 123,
        protocolo: 'BALY-2026-000123',
        status: 'solicitado',
        eventos: [{ status: 'solicitado', em: '2026-10-26T12:00:00.000Z' }],
        saldo_apos: 30,
        email: 'a***@teste.local',
      },
    })
    const [chamada] = amb.chamadasDe('redeem')
    const args = chamada?.args ?? {}
    expect(args.p_user_id).toBe(amb.participante.uid)
    expect(args.p_session_id).toBe(amb.participante.sid)
    expect(args.p_reward_id).toBe(3)
    expect(args.p_idem).toBe(dados.idem)
    const endereco = esquemaEndereco.parse(ENDERECO)
    expect(decifrarEndereco(amb.cripto, amb.participante.uid, String(args.p_endereco_enc))).toEqual(endereco)
    expect(args.p_endereco_hash).toBe(hashDoEndereco(amb.sinais, endereco))
    expect(Object.keys(args).sort()).toEqual(
      ['p_endereco_enc', 'p_endereco_hash', 'p_idem', 'p_reward_id', 'p_session_id', 'p_user_id'].sort(),
    )
    expect(amb.acessos).toEqual(['resgate.pedir'])
  })

  test('sem Turnstile → captcha_invalido; nada mais roda (nem a senha)', async () => {
    const amb = montarResgate()
    const semToken = Object.fromEntries(Object.entries(entrada()).filter(([campo]) => campo !== 'turnstile'))
    expect(await pedir(amb, semToken)).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.chamadas).toHaveLength(0)
  })

  test('endereço incompleto → entrada_invalida com endereco_incompleto no campo; nada roda', async () => {
    const amb = montarResgate()
    const r = await pedir(amb, entrada({ endereco: { ...ENDERECO, cep: '123' } }))
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { 'endereco.cep': 'endereco_incompleto' } })
    expect(amb.chamadas).toHaveLength(0)
  })

  test('do cliente nunca vêm custo, status, cifra nem user_id: campo a mais → entrada_invalida', async () => {
    const amb = montarResgate()
    for (const extra of [{ pontos: 1 }, { user_id: amb.participante.uid }, { endereco_enc: 'v1:a:b:c' }]) {
      expect((await pedir(amb, entrada(extra))).ok).toBe(false)
    }
    expect(amb.chamadasDe('redeem')).toHaveLength(0)
  })

  test('S07-V4: a reautenticação usa o e-mail da conta da sessão e encerra a sessão nova na hora', async () => {
    const amb = montarResgate()
    amb.responder('redeem', () => ({ data: RESPOSTA_REDEEM, error: null }))
    await pedir(amb, entrada())
    expect(amb.signIns).toEqual([{ email: EMAIL, password: SENHA }])
    expect(amb.signOuts).toHaveLength(1)
    expect(amb.signOuts[0]?.token).toMatch(/^nova-/)
    expect(amb.signOuts[0]?.escopo).toBe('local')
    // A sessão da chamada (o token do participante) continua: só a nova é encerrada.
    expect(amb.signOuts.some((s) => s.token === amb.participante.token)).toBe(false)
  })

  test('S07-A4: token de P sem a senha certa → senha_incorreta; o redeem não roda; a senha não vaza', async () => {
    const amb = montarResgate()
    const senhaErrada = 'senhaRoubada999'
    const r = await pedir(amb, entrada({ senha: senhaErrada }))
    expect(r).toEqual({ ok: false, erro: 'senha_incorreta' })
    expect(amb.chamadasDe('redeem')).toHaveLength(0)
    expect(JSON.stringify(r)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.registros)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.chamadas)).not.toContain(senhaErrada)
  })

  test('5 senhas erradas → acesso_bloqueado com aguarde_s; a 6ª nem chama o Auth', async () => {
    const amb = montarResgate()
    const respostas = []
    for (let i = 0; i < 5; i++) respostas.push(await pedir(amb, entrada({ senha: `errada${String(i)}x` })))
    expect(respostas.slice(0, 4).every((r) => !r.ok && r.erro === 'senha_incorreta')).toBe(true)
    expect(respostas[4]).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    const chamadasAntes = amb.signIns.length
    const sexta = await pedir(amb, entrada())
    expect(sexta).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    expect(sexta.ok ? 0 : (sexta.aguarde_s ?? 0)).toBeGreaterThan(0)
    expect(amb.signIns).toHaveLength(chamadasAntes)
  })

  test('depois de conta sair, o mesmo token → sessao_encerrada (o banco não reconhece a sessão)', async () => {
    const amb = montarResgate()
    amb.lancar('redeem', 'not_authenticated', '28000')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
  })

  test('sem token → nao_autenticado', async () => {
    const amb = montarResgate()
    expect(await pedir(amb, entrada(), null)).toEqual({ ok: false, erro: 'nao_autenticado' })
  })

  test('S07-V8: conta sinalizada → conta_restrita, nunca conta_sinalizada (§4.5); bloqueada também', async () => {
    for (const codigo of ['account_flagged', 'account_blocked']) {
      const amb = montarResgate()
      amb.lancar('redeem', codigo, '42501')
      const r = await pedir(amb, entrada())
      expect(r).toEqual({ ok: false, erro: 'conta_restrita' })
      expect(JSON.stringify(r)).not.toContain('sinalizad')
    }
  })

  test.each([
    ['out_of_stock', 'esgotado'],
    ['insufficient_points', 'saldo_insuficiente'],
    ['reward_not_found', 'premio_indisponivel'],
    ['service_paused', 'servico_pausado'],
    ['address_required', 'endereco_incompleto'],
    ['idempotency_conflict', 'erro_interno'],
    ['invalid_input', 'entrada_invalida'],
  ])('%s → %s', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('redeem', sql)
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: contrato })
  })

  test('P-154: Auth limitando a leitura da conta (429) → limite_excedido, não erro_interno; senha nem é testada', async () => {
    const amb = montarResgate()
    amb.auth.admin.getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' },
    })
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'limite_excedido' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.registros.some((x) => x.detalhe === 'getUserById: 429 over_request_rate_limit')).toBe(true)
  })

  test('P-154: sob carga, o Auth fora (5xx/rede) e o banco passageiro dão recusas de instabilidade', async () => {
    const amb = montarResgate()
    amb.auth.admin.getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 0, code: 'sem_codigo' },
    })
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'servico_pausado' })
    amb.lancar('redeem', 'deadlock detected', '40P01')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
    amb.lancar('redeem', 'Timed out acquiring connection from connection pool.', 'PGRST003')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
    amb.lancar('redeem', 'canceling statement due to statement timeout', '57014')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
  })

  test('trava ocupada (55P03) → tente_novamente', async () => {
    const amb = montarResgate()
    amb.lancar('redeem', 'canceling statement due to lock timeout', '55P03')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
  })

  test('mesmo idem devolve o mesmo resgate (o banco responde repetido)', async () => {
    const amb = montarResgate()
    amb.responder('redeem', () => ({ data: { ...RESPOSTA_REDEEM, repetido: true }, error: null }))
    const dados = entrada()
    const a = await pedir(amb, dados)
    const b = await pedir(amb, dados)
    expect(a).toEqual(b)
    expect(amb.chamadasDe('redeem').map((c) => c.args.p_idem)).toEqual([dados.idem, dados.idem])
  })

  test('P-088: o limite de 10 por hora é contado pelo serviço, mesmo quando o banco lança (sem saldo)', async () => {
    const amb = montarResgate()
    amb.lancar('redeem', 'insufficient_points')
    const respostas = []
    for (let i = 0; i < 11; i++) respostas.push(await pedir(amb, entrada()))
    expect(respostas.slice(0, 10).every((r) => !r.ok && r.erro === 'saldo_insuficiente')).toBe(true)
    expect(respostas[10]).toMatchObject({ ok: false, erro: 'limite_excedido' })
    expect(amb.chamadasDe('redeem')).toHaveLength(10)
    // A chave do contador é HMAC do usuário (nunca o id cru) e é a do participante desta sessão.
    const chaves = new Set(amb.chamadasDe('rate_hit_srv').map((c) => String(c.args.p_chave)))
    expect(chaves).toEqual(new Set([amb.sinais.chave('resgate', amb.participante.uid)]))
  })

  test('recusa devolvida rate_limited do banco → limite_excedido com aguarde_s', async () => {
    const amb = montarResgate()
    amb.responder('redeem', () => ({ data: { ok: false, motivo: 'rate_limited', aguarde_s: 120 }, error: null }))
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 120 })
  })

  test('falha ao encerrar a sessão nova é registrada, sem dado pessoal, e o resgate segue', async () => {
    const amb = montarResgate()
    amb.controle.falharSignOut = true
    amb.responder('redeem', () => ({ data: RESPOSTA_REDEEM, error: null }))
    const r = await pedir(amb, entrada())
    expect(r.ok).toBe(true)
    expect(amb.registros.some((x) => x.detalhe.startsWith('signOut'))).toBe(true)
    expect(JSON.stringify(amb.registros)).not.toContain(EMAIL)
  })

  test('P-148: token já encerrado (log_access_srv recusa a sessão) → sessao_encerrada, antes da senha', async () => {
    const amb = montarResgate()
    amb.deps = {
      ...amb.deps,
      registrarAcesso: criarRegistroDeAcesso(
        amb.deps.sql,
        () => amb.cripto,
        () => amb.sinais,
      ),
    }
    amb.lancar('log_access_srv', 'not_authenticated', '28000')
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.chamadasDe('redeem')).toHaveLength(0)
  })

  test('falha do registro de acesso (Marco Civil) → tente_novamente, antes da senha e do redeem', async () => {
    const amb = montarResgate()
    amb.deps = { ...amb.deps, registrarAcesso: () => Promise.resolve(false) }
    expect(await pedir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(amb.signIns).toHaveLength(0)
  })
})
