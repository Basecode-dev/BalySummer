import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'
import {
  CODIGO_CONVITE,
  contexto,
  EMISSOR,
  montarEquipe,
  parametrosDoEnroll,
  QR_SVG,
  SEGREDO_TOTP,
  semEsperar,
  SENHA,
  TOTP_CERTO,
  TOTP_ERRADO,
  TURNSTILE,
} from './dubles.fixture.ts'
import type { Equipe } from './dubles.fixture.ts'
import { admin, equipe, saidaMfaIniciar, sessaoEquipeDe, sessaoEquipeVencida } from './index.ts'
import { EMISSOR_DO_TOTP } from './mfa.ts'

let eq: Equipe
const CTX = contexto()
const AGORA = new Date('2026-10-27T09:00:00-03:00')
const CPF_NOVO = '39053344705'
const CPF_PARTICIPANTE = '11144477735'
const CPF_GESTAO = '52998224725'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(AGORA)
  eq = montarEquipe()
})

afterEach(() => {
  vi.useRealTimers()
})

/** Serviço de auditor qualquer (o `moderacao proximo` da S-06 tem a mesma guarda): papel e MFA no pipeline. */
const deAuditor = servico({
  nome: 'teste.moderacao',
  entrada: z.strictObject({}),
  papeis: ['auditor'],
  executar: () => Promise.resolve(ok({ fila: 0 })),
})

const chamar =
  <T>(s: (d: Equipe['deps'], c: { entrada: unknown; token: string | null; ctx: typeof CTX }) => T) =>
  (token: string | null, entrada: unknown = {}) =>
    s(eq.deps, { entrada, token, ctx: CTX })

const entrar = (email: string, senha: string, turnstile: string | null = TURNSTILE) =>
  semEsperar(
    equipe.entrar(eq.deps, { entrada: { email, senha, ...(turnstile === null ? {} : { turnstile }) }, ctx: CTX }),
  )

function erro(r: { ok: boolean; erro?: string }) {
  return r.ok ? 'ok' : r.erro
}

describe('SessaoEquipe (S02-V2)', () => {
  /** A SessaoVerificada de verdade, saída da getClaims (dublada) com estes claims. */
  async function verificada(aal: 'aal1' | 'aal2', metodos: string[], comSessao = true) {
    const amr = metodos.map((method, i) => ({ method, timestamp: Math.floor(AGORA.getTime() / 1000) + i * 60 }))
    const claims = {
      iss: EMISSOR,
      sub: randomUUID(),
      ...(comSessao ? { session_id: randomUUID() } : {}),
      role: 'authenticated',
      aal,
      amr,
    }
    const verificar = criarVerificadorDeSessao(
      { getClaims: () => Promise.resolve({ data: { claims }, error: null }) },
      { emissor: EMISSOR },
    )
    const r = await verificar('token')
    return r.ok ? r.dados : null
  }
  const daSessao = async (aal: 'aal1' | 'aal2', metodos: string[], comSessao = true) => {
    const v = await verificada(aal, metodos, comSessao)
    return v === null ? null : sessaoEquipeDe(v)
  }

  test('só nasce com aal2, TOTP no amr e session_id', async () => {
    expect(await daSessao('aal1', ['password'])).toBeNull()
    expect(await daSessao('aal2', ['password'])).toBeNull()
    expect(await daSessao('aal2', ['password', 'totp'], false)).toBeNull()
    expect(await daSessao('aal2', ['password', 'totp'])).not.toBeNull()
  })

  test('expira_em = criada_em (a senha do 1º passo) + 8 h; vence pelo relógio', async () => {
    const s = await daSessao('aal2', ['password', 'totp'])
    if (s === null) throw new Error('sessão')
    expect(s.criada_em).toBe(AGORA.getTime())
    expect(s.expira_em - s.criada_em).toBe(8 * 3600_000)
    vi.setSystemTime(AGORA.getTime() + 8 * 3600_000 - 60_000)
    expect(sessaoEquipeVencida(s)).toBe(false)
    vi.setSystemTime(AGORA.getTime() + 8 * 3600_000 + 60_000)
    expect(sessaoEquipeVencida(s)).toBe(true)
  })
})

describe('admin entrar, 1º passo (Q1): resposta única', () => {
  test('S02-V5: e-mail inexistente, senha errada, conta sem papel e revogada → o mesmo erro, sem sessão aberta', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const revogada = eq.membro('rui@teste.local', 'auditor', { cpf: CPF_NOVO })
    const linha = eq.papeis.get(revogada)
    if (linha !== undefined) linha.revogado_em = AGORA.toISOString()
    eq.participante('pedro@teste.local', CPF_PARTICIPANTE)

    const casos = [
      ['ninguem@teste.local', SENHA],
      ['ana@teste.local', 'senhaErrada1'],
      ['pedro@teste.local', SENHA],
      ['rui@teste.local', SENHA],
    ] as const
    for (const [email, senha] of casos) {
      const inicio = Date.now()
      expect(await entrar(email, senha)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
      expect(Date.now() - inicio).toBeGreaterThanOrEqual(1000)
    }
    expect(eq.sessoes.filter((s) => s.ativa)).toHaveLength(0)
  })

  test('S02-02: 5 erros bloqueiam a conta (chave própria admin:), até com a senha certa', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const respostas = []
    for (let i = 0; i < 6; i++) respostas.push(erro(await entrar('ana@teste.local', 'senhaErrada1')))
    expect(respostas).toEqual([
      'credenciais_invalidas',
      'credenciais_invalidas',
      'credenciais_invalidas',
      'credenciais_invalidas',
      'acesso_bloqueado',
      'acesso_bloqueado',
    ])
    eq.auth.signInWithPassword.mockClear()
    expect(erro(await entrar('ana@teste.local', SENHA))).toBe('acesso_bloqueado')
    expect(eq.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  test('20 senhas erradas ao mesmo tempo: no máximo 10 chegam ao Auth (a tentativa conta antes, não só a falha)', async () => {
    eq.membro('ana@teste.local', 'auditor')
    eq.auth.signInWithPassword.mockClear()
    const entrada = { email: 'ana@teste.local', senha: 'senhaErrada1', turnstile: TURNSTILE }
    const respostas = await semEsperar(
      Promise.all(Array.from({ length: 20 }, () => equipe.entrar(eq.deps, { entrada, ctx: CTX }))),
    )
    expect(eq.auth.signInWithPassword.mock.calls.length).toBeLessThanOrEqual(10)
    expect(new Set(respostas.map(erro))).toEqual(new Set(['credenciais_invalidas', 'acesso_bloqueado']))
  })

  test('token recém-emitido que não passa na getClaims → erro_interno, e a sessão nova não fica aberta', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const deps = {
      ...eq.deps,
      verificarSessao: () => Promise.resolve({ ok: false as const, erro: 'sessao_encerrada' as const }),
    }
    const r = await semEsperar(
      equipe.entrar(deps, { entrada: { email: 'ana@teste.local', senha: SENHA, turnstile: TURNSTILE }, ctx: CTX }),
    )
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(eq.sessoes.filter((s) => s.ativa)).toHaveLength(0)
  })

  test('sem token do Turnstile (admin_entrar) → captcha_invalido, sem chamar o Auth', async () => {
    eq.membro('ana@teste.local', 'auditor')
    expect(await entrar('ana@teste.local', SENHA, null)).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(eq.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(eq.deps.turnstile).toHaveBeenCalledWith(expect.objectContaining({ acao: 'admin_entrar' }))
  })

  test('S02-02: equipe com a senha certa → proximo e sessão aal1, que dá mfa_obrigatorio nos serviços da equipe', async () => {
    eq.membro('ana@teste.local', 'auditor')
    eq.membro('bia@teste.local', 'auditor', { cpf: CPF_NOVO, semFator: true })
    const ana = await entrar('ana@teste.local', SENHA)
    const bia = await entrar('bia@teste.local', SENHA)
    if (!ana.ok || !bia.ok) throw new Error('entrar')
    expect(ana.dados.proximo).toBe('totp')
    expect(bia.dados.proximo).toBe('cadastrar_totp')
    expect(await chamar(deAuditor)(ana.dados.sessao.access_token)).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
  })
})

describe('admin entrar, 2º passo (Q2)', () => {
  async function primeiroPasso(email = 'ana@teste.local') {
    const r = await entrar(email, SENHA)
    if (!r.ok) throw new Error(r.erro)
    return r.dados.sessao.access_token
  }
  const segundo = (token: string, totp: string) => equipe.entrarTotp(eq.deps, { entrada: { totp }, token, ctx: CTX })

  test('caminho feliz: sessão aal2 de até 8 h, registro de acesso e as outras sessões encerradas', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    const antiga = eq.sessao(uid, 'aal2', 3600_000)
    const token = await primeiroPasso()
    const r = await segundo(token, TOTP_CERTO)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.sessao_expira_em).toBe(new Date(AGORA.getTime() + 8 * 3600_000).toISOString())
    expect(eq.sessaoDoToken(r.dados.sessao.access_token)?.aal).toBe('aal2')
    expect(eq.sessaoDoToken(antiga)?.ativa).toBe(false)
    expect(eq.acessos).toContainEqual({ uid, rota: 'admin.entrar' })
    expect(await chamar(deAuditor)(r.dados.sessao.access_token)).toEqual({ ok: true, dados: { fila: 0 } })
  })

  test('S02-02: TOTP errado → totp_incorreto, e a sessão continua aal1', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const token = await primeiroPasso()
    expect(await segundo(token, TOTP_ERRADO)).toEqual({ ok: false, erro: 'totp_incorreto' })
    expect(eq.sessaoDoToken(token)?.aal).toBe('aal1')
  })

  test('S02-V6: registro de acesso falhando → tente_novamente e a sessão nova é encerrada (Marco Civil)', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const token = await primeiroPasso()
    eq.controle.falharRegistroDeAcesso = true
    expect(await segundo(token, TOTP_CERTO)).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(eq.sessaoDoToken(token)?.ativa).toBe(false)
  })

  test('S02-07: 2º admin entrar da mesma conta → a sessão anterior dá sessao_encerrada', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const primeira = await segundo(await primeiroPasso(), TOTP_CERTO)
    if (!primeira.ok) throw new Error(primeira.erro)
    const segunda = await segundo(await primeiroPasso(), TOTP_CERTO)
    expect(segunda.ok).toBe(true)
    expect(await chamar(equipe.eu)(primeira.dados.sessao.access_token)).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
  })

  test('10 falhas de TOTP na hora (staff_totp_check): alerta à gestão na 10ª e limite_excedido sem chamar o Auth', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const token = await primeiroPasso()
    // Acertos não contam: só as falhas.
    for (let i = 0; i < 9; i++) expect(erro(await segundo(token, TOTP_ERRADO))).toBe('totp_incorreto')
    expect(eq.auditoria.filter((a) => a.acao === 'totp_falhas')).toHaveLength(0)
    expect(erro(await segundo(token, TOTP_ERRADO))).toBe('totp_incorreto')
    expect(eq.auditoria.filter((a) => a.acao === 'totp_falhas')).toHaveLength(1)
    const antes = eq.clientesMfa.length
    expect(await segundo(token, TOTP_CERTO)).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 1200 })
    expect(eq.clientesMfa.length).toBe(antes)
    expect(eq.chamadasSql.filter((c) => c.funcao === 'staff_totp_check').at(-1)?.args).toMatchObject({
      p_falhou: false,
    })
  })

  test('15 códigos errados ao mesmo tempo: no máximo 10 chegam ao Auth (a tentativa conta antes do verify)', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const token = await primeiroPasso()
    const antes = eq.clientesMfa.length
    const respostas = await Promise.all(Array.from({ length: 15 }, () => segundo(token, TOTP_ERRADO)))
    const verificacoes = eq.clientesMfa.slice(antes).reduce((n, c) => n + c.challengeAndVerify.mock.calls.length, 0)
    expect(verificacoes).toBeLessThanOrEqual(10)
    expect(new Set(respostas.map(erro))).toEqual(new Set(['totp_incorreto', 'limite_excedido']))
  })

  test('um acerto não conta como falha de TOTP', async () => {
    eq.membro('ana@teste.local', 'auditor')
    const r = await segundo(await primeiroPasso(), TOTP_CERTO)
    expect(r.ok).toBe(true)
    expect(eq.chamadasSql.filter((c) => c.funcao === 'staff_totp_check').map((c) => c.args.p_falhou)).toEqual([false])
  })

  test('participante com sessão própria no 2º passo → sem_permissao (não vira equipe)', async () => {
    const uid = eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    expect(await segundo(eq.sessao(uid, 'aal1'), TOTP_CERTO)).toEqual({ ok: false, erro: 'sem_permissao' })
  })
})

describe('admin mfa (Q3): 1 TOTP por pessoa, QR do Auth', () => {
  function convidadoAtivo() {
    const uid = eq.criarUsuario('nova@teste.local')
    eq.papeis.set(uid, {
      papel: 'auditor',
      nome: 'Nova Pessoa',
      cpf_hash: eq.cripto.hmacCpf(CPF_NOVO),
      ativado_em: null,
      revogado_em: null,
      convite_expira_em: new Date(AGORA.getTime() + 3600_000).toISOString(),
    })
    return { uid, token: eq.sessao(uid, 'aal1') }
  }
  const mfa = (token: string, entrada: unknown) => equipe.cadastrarTotp(eq.deps, { entrada, token, ctx: CTX })

  test('S02-V7: iniciar devolve em qr_svg o totp.qr_code do enroll, sem secret nem uri', async () => {
    const { token } = convidadoAtivo()
    const r = await mfa(token, { acao: 'iniciar', nome_fator: 'Celular' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados).toEqual({ fator_id: expect.any(String) as string, qr_svg: QR_SVG })
    expect(Object.keys(r.dados).sort()).toEqual(['fator_id', 'qr_svg'])
    expect(JSON.stringify(r)).not.toContain('otpauth://')
    expect(JSON.stringify(r)).not.toContain(SEGREDO_TOTP)
  })

  test('iniciar pede ao Auth o emissor com o nome do painel (o aplicativo autenticador mostra esse nome)', async () => {
    const { token } = convidadoAtivo()
    await mfa(token, { acao: 'iniciar' })
    expect(parametrosDoEnroll.at(-1)).toMatchObject({ factorType: 'totp', issuer: EMISSOR_DO_TOTP })
    expect(EMISSOR_DO_TOTP).toBe('Baly Energia Boa - Painel')
  })

  test('confirmar: código certo ativa o papel (staff_activate), sessão aal2 e registro de acesso', async () => {
    const { uid, token } = convidadoAtivo()
    const iniciado = await mfa(token, { acao: 'iniciar' })
    if (!iniciado.ok || !('fator_id' in iniciado.dados)) throw new Error('iniciar')
    const fator = iniciado.dados.fator_id
    expect(await mfa(token, { acao: 'confirmar', fator_id: fator, codigo: TOTP_ERRADO })).toEqual({
      ok: false,
      erro: 'totp_incorreto',
    })
    const r = await mfa(token, { acao: 'confirmar', fator_id: fator, codigo: TOTP_CERTO })
    expect(r.ok).toBe(true)
    if (!r.ok || !('mfa_ativo' in r.dados)) return
    expect(r.dados.mfa_ativo).toBe(true)
    expect(eq.papeis.get(uid)?.ativado_em).not.toBeNull()
    expect(eq.acessos).toContainEqual({ uid, rota: 'admin.mfa' })
    expect(await chamar(deAuditor)(r.dados.sessao.access_token)).toEqual({ ok: true, dados: { fila: 0 } })
  })

  test('o QR de verdade do Auth (~400 KB, um retângulo por módulo) passa no esquema da saída', () => {
    const grande = `data:image/svg+xml;utf-8,<?xml version="1.0"?><svg>${'<rect x="1" y="1" width="1" height="1"/>'.repeat(10_000)}</svg>`
    expect(grande.length).toBeGreaterThan(400_000)
    expect(saidaMfaIniciar.safeParse({ fator_id: randomUUID(), qr_svg: grande }).success).toBe(true)
  })

  test('S02-09: iniciar de quem já tem um TOTP verificado → fator_ja_cadastrado', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    expect(await mfa(eq.sessao(uid, 'aal1'), { acao: 'iniciar' })).toEqual({
      ok: false,
      erro: 'fator_ja_cadastrado',
    })
    expect(await mfa(eq.sessao(uid, 'aal2'), { acao: 'iniciar' })).toEqual({
      ok: false,
      erro: 'fator_ja_cadastrado',
    })
  })

  test('confirmar com o fator já verificado → fator_ja_cadastrado, sem verify (não é uma 2ª porta de TOTP)', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    const verificado = eq.fatores.find((f) => f.uid === uid && f.status === 'verified')?.id ?? ''
    const token = eq.sessao(uid, 'aal1')
    const antes = eq.clientesMfa.length
    for (const codigo of [TOTP_ERRADO, TOTP_CERTO]) {
      expect(await mfa(token, { acao: 'confirmar', fator_id: verificado, codigo })).toEqual({
        ok: false,
        erro: 'fator_ja_cadastrado',
      })
    }
    const verificacoes = eq.clientesMfa.slice(antes).reduce((n, c) => n + c.challengeAndVerify.mock.calls.length, 0)
    expect(verificacoes).toBe(0)
    expect(eq.sessaoDoToken(token)?.aal).toBe('aal1')
  })

  test('confirmar com um fator que não é o pendente desta conta → totp_incorreto, sem verify', async () => {
    const { token } = convidadoAtivo()
    const iniciado = await mfa(token, { acao: 'iniciar' })
    if (!iniciado.ok || !('fator_id' in iniciado.dados)) throw new Error('iniciar')
    const antes = eq.clientesMfa.length
    expect(await mfa(token, { acao: 'confirmar', fator_id: randomUUID(), codigo: TOTP_CERTO })).toEqual({
      ok: false,
      erro: 'totp_incorreto',
    })
    expect(eq.clientesMfa.slice(antes).reduce((n, c) => n + c.challengeAndVerify.mock.calls.length, 0)).toBe(0)
  })

  test('convite vencido antes da confirmação → convite_invalido, sem verificar o fator', async () => {
    const { uid, token } = convidadoAtivo()
    const iniciado = await mfa(token, { acao: 'iniciar' })
    if (!iniciado.ok || !('fator_id' in iniciado.dados)) throw new Error('iniciar')
    vi.setSystemTime(AGORA.getTime() + 2 * 3600_000)
    expect(await mfa(token, { acao: 'confirmar', fator_id: iniciado.dados.fator_id, codigo: TOTP_CERTO })).toEqual({
      ok: false,
      erro: 'convite_invalido',
    })
    expect(eq.fatores.filter((f) => f.uid === uid && f.status === 'verified')).toHaveLength(0)
  })

  test('banco recusando a ativação depois do verify → o fator verificado sai (para cadastrar de novo)', async () => {
    const { uid, token } = convidadoAtivo()
    const iniciado = await mfa(token, { acao: 'iniciar' })
    if (!iniciado.ok || !('fator_id' in iniciado.dados)) throw new Error('iniciar')
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'staff_activate'
        ? Promise.resolve({ data: { ok: false, motivo: 'convite_invalido' }, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
    expect(await mfa(token, { acao: 'confirmar', fator_id: iniciado.dados.fator_id, codigo: TOTP_CERTO })).toEqual({
      ok: false,
      erro: 'convite_invalido',
    })
    expect(eq.fatores.filter((f) => f.uid === uid)).toHaveLength(0)
    expect(eq.papeis.get(uid)?.ativado_em).toBeNull()
  })

  test('quem não é da equipe (ou foi revogado) não cadastra TOTP → sem_permissao', async () => {
    const uid = eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    expect(await mfa(eq.sessao(uid, 'aal1'), { acao: 'iniciar' })).toEqual({ ok: false, erro: 'sem_permissao' })
  })
})

describe('admin ativar (Q4): código + senha, sem Turnstile', () => {
  async function convidar() {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const r = await equipe.convidar(eq.deps, {
      entrada: { email: 'nova@teste.local', cpf: CPF_NOVO, nome: 'Nova Pessoa', papel: 'auditor' },
      token: eq.sessao(gestao, 'aal2'),
      ctx: CTX,
    })
    if (!r.ok) throw new Error(r.erro)
  }
  const ativar = (codigo: string, senha = 'outraSenha90') =>
    equipe.ativar(eq.deps, { entrada: { email: 'nova@teste.local', codigo, senha }, ctx: CTX })

  test('S02-06: sem Turnstile segue normalmente; senha própria e sessão aal1 para cadastrar o TOTP', async () => {
    await convidar()
    const r = await ativar(CODIGO_CONVITE)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.proximo).toBe('cadastrar_totp')
    expect(eq.deps.turnstile).not.toHaveBeenCalled()
    expect(eq.porEmail('nova@teste.local')?.senha).toBe('outraSenha90')
    expect(eq.sessaoDoToken(r.dados.sessao.access_token)?.aal).toBe('aal1')
  })

  test('senha com menos de 12 caracteres → senha_fraca_equipe (decisão do responsável, 05/11); o convite continua valendo', async () => {
    await convidar()
    expect(await ativar(CODIGO_CONVITE, 'outraSenha9')).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_fraca_equipe' },
    })
    expect((await ativar(CODIGO_CONVITE)).ok).toBe(true)
  })

  const senhaRecusada = (reasons: string[]) => ({
    name: 'AuthWeakPasswordError',
    status: 422,
    code: 'weak_password',
    message: 'senha fraca',
    reasons,
  })

  test('S-29: senha vazada (HIBP) → senha_vazada', async () => {
    await convidar()
    eq.controle.erroNoUpdateDoAuth = senhaRecusada(['pwned'])
    expect(await ativar(CODIGO_CONVITE)).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_vazada' },
    })
  })

  test('S-29: outro motivo do Auth (tamanho) → senha_fraca, como antes', async () => {
    await convidar()
    eq.controle.erroNoUpdateDoAuth = senhaRecusada(['length'])
    expect(await ativar(CODIGO_CONVITE)).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_fraca' },
    })
  })

  test('código errado → codigo_incorreto; convite vencido (24 h) → convite_invalido', async () => {
    await convidar()
    expect(await ativar('0000000000')).toEqual({ ok: false, erro: 'codigo_incorreto' })
    vi.setSystemTime(AGORA.getTime() + 25 * 3600_000)
    expect(await ativar(CODIGO_CONVITE)).toEqual({ ok: false, erro: 'convite_invalido' })
    expect(eq.sessoes.filter((s) => s.ativa && s.uid === eq.porEmail('nova@teste.local')?.id)).toHaveLength(0)
  })
})

describe('admin convidar (X2): só gestão com MFA', () => {
  const entrada = (extra: Record<string, unknown> = {}) => ({
    email: 'nova@teste.local',
    cpf: CPF_NOVO,
    nome: 'Nova Pessoa',
    papel: 'auditor',
    ...extra,
  })
  const convidar = (token: string, dados = entrada()) => chamar(equipe.convidar)(token, dados)

  test('S02-03: auditor, logística e leitura → sem_permissao; gestão aal1 → mfa_obrigatorio', async () => {
    for (const [papel, cpf] of [
      ['auditor', '39053344705'],
      ['logistica', '86288366757'],
      ['leitura', '71428793860'],
    ] as const) {
      const uid = eq.membro(`${papel}@teste.local`, papel, { cpf })
      expect(await convidar(eq.sessao(uid, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await convidar(eq.sessao(gestao, 'aal1'))).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })

  test('caminho feliz: convite de 24 h, staff_invite com o convidado (p_user_id) e o ator da sessão', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const r = await convidar(eq.sessao(gestao, 'aal2'))
    expect(r).toEqual({ ok: true, dados: { convidado: true, expira_em: expect.any(String) as string } })
    const convidado = eq.porEmail('nova@teste.local')?.id
    const chamada = eq.chamadasSql.find((c) => c.funcao === 'staff_invite')
    expect(chamada?.args).toMatchObject({ p_actor: gestao, p_user_id: convidado, p_papel: 'auditor' })
    expect(chamada?.args.p_cpf_hash).toBe(eq.cripto.hmacCpf(CPF_NOVO))
    expect(JSON.stringify(eq.chamadasSql)).not.toContain(CPF_NOVO)
  })

  test('S02-04: cpf_participante, cpf_ja_na_equipe, ja_na_equipe e email_indisponivel', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    eq.membro('ana@teste.local', 'auditor', { cpf: '86288366757' })
    eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    const token = eq.sessao(gestao, 'aal2')
    expect(erro(await convidar(token, entrada({ cpf: CPF_PARTICIPANTE })))).toBe('cpf_participante')
    expect(erro(await convidar(token, entrada({ cpf: '86288366757' })))).toBe('cpf_ja_na_equipe')
    expect(erro(await convidar(token, entrada({ email: 'ana@teste.local' })))).toBe('ja_na_equipe')
    expect(erro(await convidar(token, entrada({ email: 'pedro@teste.local' })))).toBe('email_indisponivel')
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })

  test('reativação de conta revogada: sem inviteUserByEmail, staff_invite com o usuario_id do check', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    const revogada = '5d2c7a10-3b4e-4f6a-8c9d-0e1f2a3b4c5d'
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) => {
      if (funcao === 'staff_invite_check') {
        return Promise.resolve({ data: { ok: true, reconvite: 'revogado', usuario_id: revogada }, error: null })
      }
      if (funcao === 'staff_invite') {
        const expira_em = new Date(Date.now() + 24 * 3600_000).toISOString()
        return Promise.resolve({ data: { ok: true, expira_em, reconvite: 'revogado' }, error: null })
      }
      return original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })
    })
    const r = await convidar(token)
    expect(r).toEqual({ ok: true, dados: { convidado: true, expira_em: expect.any(String) as string } })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
    const chamada = eq.deps.sql.rpc.mock.calls.find(([funcao]) => funcao === 'staff_invite')
    expect(chamada?.[1]).toMatchObject({ p_actor: gestao, p_user_id: revogada, p_papel: 'auditor' })
  })

  test('reativação sem usuario_id (resposta inesperada do check) → erro_interno, sem convite nem staff_invite', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'staff_invite_check'
        ? Promise.resolve({ data: { ok: true, reconvite: 'revogado', usuario_id: null }, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
    expect(await convidar(token)).toEqual({ ok: false, erro: 'erro_interno' })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
    expect(eq.deps.sql.rpc.mock.calls.some(([funcao]) => funcao === 'staff_invite')).toBe(false)
  })

  test('staff_invite recusando → o usuário que o convite acabou de criar é apagado do Auth', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'staff_invite'
        ? Promise.resolve({ data: { ok: false, motivo: 'cpf_ja_na_equipe' }, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
    expect(erro(await convidar(token))).toBe('cpf_ja_na_equipe')
    expect(eq.porEmail('nova@teste.local')).toBeUndefined()
  })
})

describe('admin reenviar-convite (10/11): o botão "Reenviar convite" da tela Equipe', () => {
  const ALVO = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const reenviar = (token: string, dados: unknown = { usuario_id: ALVO }) =>
    chamar(equipe.reenviarConvite)(token, dados)
  /** `staff_invite_resend` respondendo `resposta`; o resto do banco segue o dublê. */
  function banco(resposta: unknown) {
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'staff_invite_resend'
        ? Promise.resolve({ data: resposta, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
  }
  const pendente = () => ({
    ok: true,
    email: 'nina@teste.local',
    expira_em: new Date(Date.now() + 24 * 3600_000).toISOString(),
  })
  const chamouOBanco = () => eq.deps.sql.rpc.mock.calls.some(([funcao]) => funcao === 'staff_invite_resend')

  test('só gestão: auditor → sem_permissao; gestão aal1 → mfa_obrigatorio; nada chega ao banco nem ao Auth', async () => {
    banco(pendente())
    const auditor = eq.membro('auditor@teste.local', 'auditor', { cpf: CPF_NOVO })
    expect(await reenviar(eq.sessao(auditor, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await reenviar(eq.sessao(gestao, 'aal1'))).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(chamouOBanco()).toBe(false)
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })

  test('caminho feliz: o banco confere e devolve o e-mail, o Auth reenvia; a resposta não traz o e-mail', async () => {
    banco(pendente())
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const r = await reenviar(eq.sessao(gestao, 'aal2'))
    expect(r).toEqual({ ok: true, dados: { convidado: true, expira_em: expect.any(String) as string } })
    expect(JSON.stringify(r)).not.toContain('nina@teste.local')
    const chamada = eq.deps.sql.rpc.mock.calls.find(([funcao]) => funcao === 'staff_invite_resend')
    expect(chamada?.[1]).toMatchObject({ p_actor: gestao, p_user_id: ALVO })
    expect(eq.auth.admin.inviteUserByEmail).toHaveBeenCalledTimes(1)
    expect(eq.auth.admin.inviteUserByEmail.mock.calls[0]?.[0]).toBe('nina@teste.local')
  })

  test('convite que não está pendente (aceito, revogado, desconhecido) → convite_nao_pendente, sem e-mail', async () => {
    banco({ ok: false, motivo: 'invite_not_pending' })
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await reenviar(eq.sessao(gestao, 'aal2'))).toEqual({ ok: false, erro: 'convite_nao_pendente' })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })

  test('confirmou o e-mail entre a conferência e o envio (Auth: email_exists) → convite_nao_pendente', async () => {
    // A pessoa já tem conta confirmada: o dublê do Auth recusa o convite como o hospedado.
    eq.membro('nina@teste.local', 'auditor', { cpf: '86288366757' })
    banco(pendente())
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await reenviar(eq.sessao(gestao, 'aal2'))).toEqual({ ok: false, erro: 'convite_nao_pendente' })
  })

  test('limite dos convites e resposta fora do formato do banco', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    banco({ ok: false, motivo: 'rate_limited', aguarde_s: 600 })
    expect(await reenviar(token)).toMatchObject({ ok: false, erro: 'limite_excedido' })
    banco({ ok: true, email: null })
    expect(await reenviar(token)).toEqual({ ok: false, erro: 'erro_interno' })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })

  test('entrada: só o id da pessoa, em UUID (nada de e-mail, CPF ou papel vindo da tela)', async () => {
    banco(pendente())
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    expect(erro(await reenviar(token, { usuario_id: 'nao-e-uuid' }))).toBe('entrada_invalida')
    expect(erro(await reenviar(token, { usuario_id: ALVO, email: 'outra@teste.local' }))).toBe('entrada_invalida')
    expect(erro(await reenviar(token, {}))).toBe('entrada_invalida')
    expect(chamouOBanco()).toBe(false)
  })
})

describe('admin papel (X3): dar e tirar', () => {
  test('S02-05: próprio papel → proprio_papel; tirar a última gestão → ultimo_gestor', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    const papel = (entrada: unknown) => chamar(equipe.definirPapel)(token, entrada)
    expect(erro(await papel({ usuario_id: gestao, papel: 'auditor', acao: 'dar' }))).toBe('proprio_papel')
    const outra = eq.membro('outra@teste.local', 'gestao', { cpf: CPF_NOVO })
    const tokenOutra = eq.sessao(outra, 'aal2')
    expect(await papel({ usuario_id: outra, papel: 'gestao', acao: 'tirar' })).toEqual({
      ok: true,
      dados: { papeis: [] },
    })
    // A outra gestão foi revogada: na mesma sessão, já não age; a que sobrou continua.
    expect(
      erro(await chamar(equipe.definirPapel)(tokenOutra, { usuario_id: gestao, papel: 'gestao', acao: 'tirar' })),
    ).toBe('sem_permissao')
    expect(eq.papeis.get(gestao)?.revogado_em).toBeNull()
    // Na corrida (duas gestões removendo uma à outra), o banco trava as linhas e recusa a segunda: ultimo_gestor.
    const terceira = eq.membro('terceira@teste.local', 'gestao', { cpf: '86288366757' })
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'set_staff_role'
        ? Promise.resolve({ data: { ok: false, motivo: 'ultimo_gestor' }, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
    expect(erro(await papel({ usuario_id: terceira, papel: 'gestao', acao: 'tirar' }))).toBe('ultimo_gestor')
  })

  test('S02-05: auditor revogado → o próximo comando, na mesma sessão, dá sem_permissao (efeito imediato)', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const auditor = eq.membro('ana@teste.local', 'auditor', { cpf: CPF_NOVO })
    const tokenAuditor = eq.sessao(auditor, 'aal2')
    expect((await chamar(deAuditor)(tokenAuditor)).ok).toBe(true)
    const r = await chamar(equipe.definirPapel)(eq.sessao(gestao, 'aal2'), {
      usuario_id: auditor,
      papel: 'auditor',
      acao: 'tirar',
    })
    expect(r).toEqual({ ok: true, dados: { papeis: [] } })
    expect(await chamar(deAuditor)(tokenAuditor)).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('tirar um papel que a pessoa não tem → papel_invalido; dar troca o papel', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const auditor = eq.membro('ana@teste.local', 'auditor', { cpf: CPF_NOVO })
    const token = eq.sessao(gestao, 'aal2')
    const papel = (entrada: unknown) => chamar(equipe.definirPapel)(token, entrada)
    expect(erro(await papel({ usuario_id: auditor, papel: 'logistica', acao: 'tirar' }))).toBe('papel_invalido')
    expect(await papel({ usuario_id: auditor, papel: 'logistica', acao: 'dar' })).toEqual({
      ok: true,
      dados: { papeis: ['logistica'] },
    })
    expect(eq.papeis.get(auditor)?.papel).toBe('logistica')
  })

  test('dar papel a quem não é da equipe (ou foi revogado) → papel_invalido (staff_not_found do banco)', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const pedro = eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    const r = await chamar(equipe.definirPapel)(eq.sessao(gestao, 'aal2'), {
      usuario_id: pedro,
      papel: 'auditor',
      acao: 'dar',
    })
    expect(r).toEqual({ ok: false, erro: 'papel_invalido' })
    expect(eq.papeis.has(pedro)).toBe(false)
  })
})

describe('admin convidar: 10 por hora por gestor (staff_invite_check)', () => {
  test('o 11º convite da hora → limite_excedido, com a espera, sem chamar o Auth', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    for (let i = 0; i < 10; i++) {
      const r = await chamar(equipe.convidar)(token, {
        email: `pessoa${String(i)}@teste.local`,
        cpf: CPF_PARTICIPANTE,
        nome: 'Pessoa Convidada',
        papel: 'auditor',
      })
      expect(r.ok).toBe(true)
      const linha = eq.papeis.get(eq.porEmail(`pessoa${String(i)}@teste.local`)?.id ?? '')
      if (linha !== undefined) linha.revogado_em = AGORA.toISOString()
    }
    eq.auth.admin.inviteUserByEmail.mockClear()
    const r = await chamar(equipe.convidar)(token, {
      email: 'decima-primeira@teste.local',
      cpf: CPF_NOVO,
      nome: 'Pessoa Convidada',
      papel: 'auditor',
    })
    expect(r).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 600 })
    expect(eq.auth.admin.inviteUserByEmail).not.toHaveBeenCalled()
  })
})

describe('admin eu (Q6) e a sessão da equipe', () => {
  test('auditor aal2: nome, papel, MFA ativo, prazo da sessão e o menu do papel', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    const r = await chamar(equipe.eu)(eq.sessao(uid, 'aal2'))
    expect(r).toEqual({
      ok: true,
      dados: {
        nome: 'Pessoa auditor',
        papeis: ['auditor'],
        adm: false,
        mfa_ativo: true,
        sessao_expira_em: new Date(AGORA.getTime() + 8 * 3600_000).toISOString(),
        // S-24: a planilha de participantes logo depois da moderação.
        telas: ['moderacao', 'participantes', 'conferencia', 'resumo', 'estoque', 'catalogo'],
      },
    })
  })

  test('S-24: a gestão também tem a planilha de participantes; S-25: a logística também; a leitura, não', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao')
    const r = await chamar(equipe.eu)(eq.sessao(gestao, 'aal2'))
    expect(r.ok && r.dados.telas).toEqual([
      'dashboard',
      'resumo',
      'moderacao',
      'participantes',
      'conferencia',
      'resgates',
      'estoque',
      'catalogo',
      'auditoria',
      'usuarios',
      'lgpd',
    ])
    const leitura = eq.membro('leitura@teste.local', 'leitura', { cpf: CPF_NOVO })
    const deLeitura = await chamar(equipe.eu)(eq.sessao(leitura, 'aal2'))
    expect(deLeitura.ok && deLeitura.dados.telas).not.toContain('participantes')
    const logistica = eq.membro('logistica@teste.local', 'logistica', { cpf: '12345678062' })
    const deLogistica = await chamar(equipe.eu)(eq.sessao(logistica, 'aal2'))
    expect(deLogistica.ok && deLogistica.dados.telas).toContain('participantes')
  })

  test('as telas vêm do banco (staff_me): a leitura vê painel, resumo e auditoria (contrato §2.15; 12/11)', async () => {
    const uid = eq.membro('leitura@teste.local', 'leitura')
    const r = await chamar(equipe.eu)(eq.sessao(uid, 'aal2'))
    expect(r.ok && r.dados.telas).toEqual(['dashboard', 'resumo', 'auditoria'])
    // A logística também tem o Resumo (a visão dela é decidida no banco).
    const log = eq.membro('logistica@teste.local', 'logistica', { cpf: CPF_NOVO })
    const deLog = await chamar(equipe.eu)(eq.sessao(log, 'aal2'))
    expect(deLog.ok && deLog.dados.telas).toEqual(['conferencia', 'participantes', 'resgates', 'resumo', 'estoque'])
  })

  test('tela que o site não conhece (rollback do site com o banco já aplicado): ignorada, e o painel continua', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation(async (funcao, args) => {
      const r = await (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null }))
      if (funcao !== 'staff_me' || typeof r.data !== 'object' || r.data === null) return r
      return { ...r, data: { ...r.data, telas: ['moderacao', 'tela_do_futuro', 'participantes'] } }
    })
    const r = await chamar(equipe.eu)(eq.sessao(uid, 'aal2'))
    expect(r.ok && r.dados.telas).toEqual(['moderacao', 'participantes'])
  })

  test('com aal1: telas vazias e MFA pendente; participante → sem_permissao', async () => {
    const uid = eq.membro('ana@teste.local', 'auditor')
    const r = await chamar(equipe.eu)(eq.sessao(uid, 'aal1'))
    expect(r.ok && r.dados).toMatchObject({ telas: [], mfa_ativo: false })
    const pedro = eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    expect(await chamar(equipe.eu)(eq.sessao(pedro, 'aal1'))).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('auditor aal1 e auditor aal2 são usuários diferentes: só o aal2 passa (o verify apaga as aal1 da mesma conta)', async () => {
    const um = eq.membro('um@teste.local', 'auditor')
    const dois = eq.membro('dois@teste.local', 'auditor', { cpf: CPF_NOVO })
    const tokenAal1 = eq.sessao(um, 'aal1')
    const tokenAal2 = eq.sessao(dois, 'aal2')
    expect(await chamar(deAuditor)(tokenAal1)).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect((await chamar(deAuditor)(tokenAal2)).ok).toBe(true)
  })

  test('S02-03: serviço só de auditor recusa a gestão (sem hierarquia); sessão com mais de 8 h → sessao_equipe_expirada', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await chamar(deAuditor)(eq.sessao(gestao, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    const auditor = eq.membro('ana@teste.local', 'auditor', { cpf: CPF_NOVO })
    const quase = eq.sessao(auditor, 'aal2', 8 * 3600_000 - 60_000)
    const vencida = eq.sessao(auditor, 'aal2', 8 * 3600_000 + 60_000)
    expect((await chamar(deAuditor)(quase)).ok).toBe(true)
    expect(await chamar(deAuditor)(vencida)).toEqual({ ok: false, erro: 'sessao_equipe_expirada' })
    expect(await chamar(equipe.eu)(vencida)).toEqual({ ok: false, erro: 'sessao_equipe_expirada' })
  })

  test('S02-10: a sessão da recuperação de senha (aal1, otp) não passa em nenhum serviço da equipe', async () => {
    const auditor = eq.membro('ana@teste.local', 'auditor')
    const recuperacao = eq.sessao(auditor, 'aal1')
    expect(await chamar(deAuditor)(recuperacao)).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(await chamar(admin.lgpdListar)(recuperacao)).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
  })
})

describe('admin lgpd listar (W1; S01-20, P-070)', () => {
  beforeEach(() => {
    for (let id = 1; id <= 3; id++) {
      eq.pedidosLgpd.push({
        id,
        protocolo: `LGPD-${String(id).padStart(6, '0')}`,
        tipo: id % 2 === 0 ? 'exclusao' : 'acesso',
        status: 'pendente',
        em: AGORA.toISOString(),
      })
    }
  })

  test('a gestão vê os pedidos sem dado pessoal, por cursor', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    const pagina = await chamar(admin.lgpdListar)(token, { limite: 2 })
    expect(pagina.ok).toBe(true)
    if (!pagina.ok) return
    expect(pagina.dados.itens.map((p) => p.protocolo)).toEqual(['LGPD-000003', 'LGPD-000002'])
    // S-10: os campos do atendimento entram; nome, CPF, e-mail e user_id continuam fora.
    // S-10: `a_concluir` (exclusão com o acesso ainda aberto) entra; a data do fim do login, não.
    expect(Object.keys(pagina.dados.itens[0] ?? {}).sort()).toEqual([
      'a_concluir',
      'baixado_em',
      'disponivel_ate',
      'em',
      'executado_em',
      'prazo_ate',
      'prazo_situacao',
      'protocolo',
      'resposta_motivo',
      'status',
      'tipo',
    ])
    const cursor = pagina.dados.proximo_cursor
    expect(cursor).toEqual(expect.any(String))
    const resto = await chamar(admin.lgpdListar)(token, { cursor, limite: 2 })
    expect(resto.ok && resto.dados).toEqual({
      itens: [expect.objectContaining({ protocolo: 'LGPD-000001' })],
      proximo_cursor: null,
      // S-10: os totais valem para todos os pendentes, não só para a página.
      pendentes: 3,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 0,
    })
    expect(await chamar(admin.lgpdListar)(token, { cursor: 'x!' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(await chamar(admin.lgpdListar)(token, { limite: 201 })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })

  test('P-107: a leitura dos pedidos registra o acesso (Marco Civil); sem o registro, tente_novamente', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    expect((await chamar(admin.lgpdListar)(token)).ok).toBe(true)
    expect(eq.acessos).toContainEqual({ uid: gestao, rota: 'admin.lgpdListar' })
    eq.controle.falharRegistroDeAcesso = true
    expect(await chamar(admin.lgpdListar)(token)).toEqual({ ok: false, erro: 'tente_novamente' })
  })

  test('participante, auditor, logística e leitura → sem_permissao', async () => {
    const pedro = eq.participante('pedro@teste.local', CPF_PARTICIPANTE)
    expect(await chamar(admin.lgpdListar)(eq.sessao(pedro, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    for (const [papel, cpf] of [
      ['auditor', '39053344705'],
      ['logistica', '86288366757'],
      ['leitura', '71428793860'],
    ] as const) {
      const uid = eq.membro(`${papel}@teste.local`, papel, { cpf })
      expect(await chamar(admin.lgpdListar)(eq.sessao(uid, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    }
  })
})

describe('admin usuarios (X1; staff_list, só gestão)', () => {
  const ID = '6e1f2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b'
  const LINHA = {
    usuario_id: ID,
    nome: 'Ana Ribeiro',
    email: 'ana@teste.local',
    papel: 'auditor',
    situacao: 'ativo',
    mfa_ativo: true,
    ultimo_acesso_em: '2026-10-25T12:00:00+00:00',
    criado_em: '2026-10-24T12:00:00+00:00',
  }

  function comStaffList(resposta: unknown) {
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'staff_list'
        ? Promise.resolve({ data: resposta, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
  }

  test('lista com um papel por pessoa e cursor opaco (criado_em, id) que volta ao banco', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    const token = eq.sessao(gestao, 'aal2')
    comStaffList({ itens: [LINHA], proximo: { em: LINHA.criado_em, id: ID } })
    const r = await chamar(admin.usuarios)(token, { limite: 1 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.itens).toEqual([
      {
        usuario_id: ID,
        nome: 'Ana Ribeiro',
        email: 'ana@teste.local',
        papeis: ['auditor'],
        situacao: 'ativo',
        mfa_ativo: true,
        ultimo_acesso_em: '2026-10-25T12:00:00+00:00',
      },
    ])
    const cursor = r.dados.proximo_cursor ?? ''
    expect(cursor).not.toContain(ID)
    await chamar(admin.usuarios)(token, { cursor, limite: 1 })
    const segunda = eq.deps.sql.rpc.mock.calls.filter(([funcao]) => funcao === 'staff_list')[1]
    expect(segunda?.[1]).toMatchObject({ p_antes_em: LINHA.criado_em, p_antes_id: ID, p_limite: 1, p_actor: gestao })
  })

  test('a lista (nome e e-mail da equipe) registra o acesso, como a dos pedidos LGPD', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    comStaffList({ itens: [LINHA], proximo: null })
    expect((await chamar(admin.usuarios)(eq.sessao(gestao, 'aal2'))).ok).toBe(true)
    expect(eq.acessos).toContainEqual({ uid: gestao, rota: 'admin.usuarios' })
  })

  test('cursor adulterado → entrada_invalida; outros papéis → sem_permissao', async () => {
    const gestao = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await chamar(admin.usuarios)(eq.sessao(gestao, 'aal2'), { cursor: 'x!' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    const auditor = eq.membro('auditor@teste.local', 'auditor', { cpf: '39053344705' })
    expect(await chamar(admin.usuarios)(eq.sessao(auditor, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
  })
})
