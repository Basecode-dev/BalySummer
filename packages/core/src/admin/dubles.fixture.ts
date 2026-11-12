import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import type { AuthSessao, MfaDoUsuario } from '../db/authSessao.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import type { DbUsuario } from '../db/dbUsuario.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { criarConsumidorDeLimite, criarRegistroDeAcesso } from '../nucleo/contadores.ts'
import { ok } from '../nucleo/erros.ts'
import { criarConferidorDePapel } from '../nucleo/papel.ts'
import type { Contexto, Dependencias, Papel } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'

/**
 * Dublê do Auth (senha, convite, MFA) e das funções da equipe (S-02) para os testes dos serviços: um "banco" em
 * memória com as regras de que os serviços dependem (papel ativo, sessão ≤ 8 h, `aal2` + TOTP + fator verificado,
 * convite de 24 h, última gestão). As assinaturas SQL são as que a frente A assumiu da S-02 (a migração é da frente
 * B); as regras de verdade são provadas no pgTAP dela. O verify do TOTP apaga as outras sessões `aal1`, como o Auth.
 */

export const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
export const TURNSTILE = 'token-do-widget'
export const SENHA = 'senhaBoa123'
export const TOTP_CERTO = '123456'
export const TOTP_ERRADO = '654321'
export const CODIGO_CONVITE = '1234567890'
/** O que o Auth devolve no `enroll` e nunca pode sair do serviço. */
export const SEGREDO_TOTP = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
export const URI_TOTP = `otpauth://totp/Baly:equipe?secret=${SEGREDO_TOTP}&issuer=Baly`
/** Os parâmetros de cada `mfa.enroll` do dublê, na ordem, para os testes conferirem o que o serviço pediu ao Auth. */
export const parametrosDoEnroll: unknown[] = []
/** O QR desenhado (módulos pretos), como o Auth gera: a URI está codificada no desenho, não em texto. */
export const QR_SVG = 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h7v7H0z"/></svg>'
const OITO_HORAS = 8 * 3600_000
/**
 * private.telas_do_papel da frente B (contrato §2.15: a leitura também vê a auditoria; 12/11: o "Resumo" para os
 * quatro papéis, com a visão decidida no banco).
 */
const TELAS_DO_PAPEL: Readonly<Record<Papel, readonly string[]>> = {
  auditor: ['moderacao', 'conferencia', 'resumo', 'estoque', 'catalogo'],
  logistica: ['resgates', 'resumo', 'estoque'],
  gestao: [
    'dashboard',
    'resumo',
    'moderacao',
    'conferencia',
    'resgates',
    'estoque',
    'catalogo',
    'auditoria',
    'usuarios',
    'lgpd',
  ],
  leitura: ['dashboard', 'resumo', 'auditoria'],
}

export function contexto(ip = '198.51.100.20'): Contexto {
  return { ip: criarIpConfiavel(ip), user_agent: 'teste/1.0', aparelho: 'aparelho-equipe' }
}

interface Usuario {
  id: string
  email: string
  senha: string
  confirmado: boolean
  convidadoEm: number | null
  criadoEm: number
}

interface SessaoAuth {
  sid: string
  uid: string
  aal: 'aal1' | 'aal2'
  amr: { method: string; timestamp: number }[]
  ativa: boolean
  criadaEm: number
}

/** O JWT congela `aal` e `amr` do momento em que foi emitido; a sessão no banco muda depois (verify do TOTP). */
interface Token {
  sessao: SessaoAuth
  aal: 'aal1' | 'aal2'
  amr: { method: string; timestamp: number }[]
}

interface Fator {
  id: string
  uid: string
  status: 'unverified' | 'verified'
}

export interface LinhaDaEquipe {
  papel: Papel
  nome: string | null
  cpf_hash: string | null
  ativado_em: string | null
  revogado_em: string | null
  convite_expira_em: string | null
}

interface ErroFalso {
  name: string
  status: number
  code: string
  message: string
}

function erroDoAuth(code: string, status: number): ErroFalso {
  return { name: 'AuthApiError', status, code, message: `mensagem do Auth (${code})` }
}

const ORIGEM_DAS_JANELAS = Date.parse('2000-01-01T00:00:00-03:00')
const iso = (ms: number) => new Date(ms).toISOString()

export function montarEquipe() {
  const cripto = criarCripto(envDeTeste())
  const sinais = criarSinais(Buffer.alloc(32, 7).toString('base64'))

  const usuarios = new Map<string, Usuario>()
  const tokens = new Map<string, Token>()
  const sessoes: SessaoAuth[] = []
  const fatores: Fator[] = []
  const papeis = new Map<string, LinhaDaEquipe>()
  const perfis = new Map<string, { cpf_hash: string }>()
  const pedidosLgpd: { id: number; protocolo: string; tipo: string; status: string; em: string }[] = []
  const contadores = new Map<string, number>()
  const falhasDeLogin = new Map<string, { falhas: number; ate: number | null }>()
  const codigosDeConvite = new Map<string, string>()
  const acessos: { uid: string; rota: string }[] = []
  const auditoria: { ator: string; acao: string }[] = []
  const controle = { falharRegistroDeAcesso: false }

  const agora = () => Date.now()
  const porEmail = (email: string) => [...usuarios.values()].find((u) => u.email === email)
  const porId = (id: string) => [...usuarios.values()].find((u) => u.id === id)
  const sessaoPorSid = (sid: unknown) => sessoes.find((s) => s.sid === sid)
  const verificados = (uid: string) => fatores.filter((f) => f.uid === uid && f.status === 'verified')

  function emitir(sessao: SessaoAuth) {
    const access_token = `acesso-${randomUUID()}`
    tokens.set(access_token, { sessao, aal: sessao.aal, amr: sessao.amr.map((m) => ({ ...m })) })
    return {
      access_token,
      refresh_token: `renova-${randomUUID()}`,
      expires_in: 3600,
      expires_at: Math.floor(agora() / 1000) + 3600,
      token_type: 'bearer',
    }
  }

  function novaSessao(uid: string, metodo: string, criadaHaMs = 0) {
    const criadaEm = agora() - criadaHaMs
    const sessao: SessaoAuth = {
      sid: randomUUID(),
      uid,
      aal: 'aal1',
      amr: [{ method: metodo, timestamp: Math.floor(criadaEm / 1000) }],
      ativa: true,
      criadaEm,
    }
    sessoes.push(sessao)
    return emitir(sessao)
  }

  /** `private.sessao_valida`: sessão viva do usuário; na equipe (linha em admin_roles, até revogada), ≤ 8 h. */
  function sessaoValida(uid: unknown, sid: unknown): boolean {
    const s = sessaoPorSid(sid)
    if (s?.ativa !== true || s.uid !== uid) return false
    return !papeis.has(s.uid) || agora() - s.criadaEm < OITO_HORAS
  }

  /** `private.papel` com o motivo do `papel_srv` (null = vale). */
  function motivoDoPapel(uid: unknown, sid: unknown, lista: readonly string[]): string | null {
    const linha = papeis.get(String(uid))
    if (linha === undefined || !lista.includes(linha.papel) || linha.ativado_em === null || linha.revogado_em !== null)
      return 'forbidden'
    const s = sessaoPorSid(sid)
    if (s?.ativa !== true || s.uid !== uid) return 'not_authenticated'
    if (!sessaoValida(uid, sid)) return 'staff_session_expired'
    const totpRecente = s.amr.some((m) => m.method === 'totp' && agora() - m.timestamp * 1000 < OITO_HORAS)
    if (s.aal !== 'aal2' || !totpRecente || verificados(s.uid).length === 0) return 'mfa_required'
    return null
  }

  const resp = (data: unknown): RespostaSql => ({ data, error: null })
  const excecao = (message: string, code = 'P0001'): RespostaSql => ({ data: null, error: { code, message } })
  const recusa = (motivo: string): RespostaSql => resp({ ok: false, motivo })
  const segundos = (janela: unknown) => Number(/^(\d+) seconds$/.exec(String(janela))?.[1] ?? NaN)
  const gestoesAtivas = () =>
    [...papeis.values()].filter((l) => l.papel === 'gestao' && l.ativado_em !== null && l.revogado_em === null)

  const funcoes: Record<string, (a: Readonly<Record<string, unknown>>) => RespostaSql> = {
    rate_hit_srv: (a) => {
      if (!/^[a-z_]+:[0-9a-f]{64}$/.test(String(a.p_chave))) return excecao('invalid_key', '22023')
      const janela = segundos(a.p_janela)
      const indice = Math.floor((agora() - ORIGEM_DAS_JANELAS) / (janela * 1000))
      const chave = `${String(a.p_chave)}|${String(indice)}`
      const total = (contadores.get(chave) ?? 0) + 1
      contadores.set(chave, total)
      return resp(total <= Number(a.p_limite))
    },
    login_check_srv: (a) => {
      const ate = falhasDeLogin.get(String(a.p_chave))?.ate ?? null
      return resp(ate !== null && ate > agora() ? { bloqueado: true, ate: iso(ate) } : { bloqueado: false })
    },
    login_fail_srv: (a) => {
      const b = falhasDeLogin.get(String(a.p_chave)) ?? { falhas: 0, ate: null }
      b.falhas++
      if (b.falhas >= 5 && b.ate === null) b.ate = agora() + 15 * 60_000
      falhasDeLogin.set(String(a.p_chave), b)
      return resp({ bloqueado: b.ate !== null, ate: b.ate === null ? null : iso(b.ate), falhas: b.falhas })
    },
    login_alerta_srv: () => resp({ avisado: false }),
    log_access_srv: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      if (controle.falharRegistroDeAcesso) return excecao('canceling statement due to statement timeout', '57014')
      acessos.push({ uid: String(a.p_user_id), rota: String(a.p_rota) })
      return resp({ ok: true, novo: true })
    },
    papel_srv: (a) => {
      const motivo = motivoDoPapel(a.p_user_id, a.p_session_id, a.p_papeis as string[])
      return resp(motivo === null ? { ok: true } : { ok: false, motivo })
    },
    // Formatos reais da migração `equipe_painel` da frente B (25/10): ver o relatório do Dia 3.
    staff_me: (a) => {
      const uid = String(a.p_user_id)
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const linha = papeis.get(uid)
      const s = sessaoPorSid(a.p_session_id)
      if (linha?.revogado_em !== null || s === undefined) return excecao('forbidden', '42501')
      const valido = motivoDoPapel(uid, s.sid, [linha.papel]) === null
      const totp = s.amr.filter((m) => m.method === 'totp').map((m) => m.timestamp * 1000)
      return resp({
        nome: linha.nome,
        papel: linha.papel,
        // S-09 (brindes_por_faixa): o administrador é auditor com admin_roles.adm; o dublê não tem nenhum.
        adm: false,
        ativado_em: linha.ativado_em,
        papel_valido: valido,
        mfa: {
          aal: s.aal,
          fatores: verificados(uid).length,
          totp_em: totp.length === 0 ? null : iso(Math.max(...totp)),
        },
        sessao: { criada_em: iso(s.criadaEm), expira_em: iso(s.criadaEm + OITO_HORAS) },
        telas: valido ? TELAS_DO_PAPEL[linha.papel] : [],
      })
    },
    staff_invite_check: (a) => {
      if (motivoDoPapel(a.p_actor, a.p_session_id, ['gestao']) !== null) return excecao('forbidden', '42501')
      // 10 por hora por gestor, contados mesmo na recusa.
      const chave = `convite:${String(a.p_actor)}|${String(Math.floor(agora() / 3600_000))}`
      const total = (contadores.get(chave) ?? 0) + 1
      contadores.set(chave, total)
      if (total > 10) return resp({ ok: false, motivo: 'rate_limited', aguarde_s: 600 })
      const u = porEmail(String(a.p_email))
      if (u !== undefined && papeis.get(u.id)?.revogado_em === null) return recusa('ja_na_equipe')
      const cpf = String(a.p_cpf_hash)
      if ([...papeis.values()].some((l) => l.cpf_hash === cpf && l.revogado_em === null))
        return recusa('cpf_ja_na_equipe')
      if ([...perfis.values()].some((p) => p.cpf_hash === cpf)) return recusa('cpf_participante')
      // Qualquer outra conta do Auth com o e-mail (participante, cadastro pendente, equipe revogada).
      if (u !== undefined) return recusa('email_indisponivel')
      return resp({ ok: true })
    },
    staff_invite: (a) => {
      if (motivoDoPapel(a.p_actor, a.p_session_id, ['gestao']) !== null) return excecao('forbidden', '42501')
      const uid = String(a.p_user_id)
      const u = porId(uid)
      const convidado = typeof u?.convidadoEm === 'number' && !u.confirmado
      if (!convidado || papeis.has(uid) || perfis.has(uid)) {
        return excecao('invalid_input', '22023')
      }
      const cpf = String(a.p_cpf_hash)
      if ([...papeis.values()].some((l) => l.cpf_hash === cpf && l.revogado_em === null))
        return recusa('cpf_ja_na_equipe')
      if ([...perfis.values()].some((p) => p.cpf_hash === cpf)) return recusa('cpf_participante')
      const expira = iso(agora() + 24 * 3600_000)
      papeis.set(uid, {
        papel: a.p_papel as Papel,
        nome: String(a.p_nome),
        cpf_hash: cpf,
        ativado_em: null,
        revogado_em: null,
        convite_expira_em: expira,
      })
      auditoria.push({ ator: String(a.p_actor), acao: 'convite_criado' })
      return resp({ ok: true, expira_em: expira })
    },
    staff_activate: (a) => {
      const uid = String(a.p_user_id)
      if (!sessaoValida(uid, a.p_session_id)) return excecao('not_authenticated', '28000')
      const linha = papeis.get(uid)
      if (linha?.revogado_em !== null) return excecao('forbidden', '42501')
      if (linha.ativado_em !== null) return resp({ ok: true, ativado_em: linha.ativado_em, novo: false })
      if (Date.parse(linha.convite_expira_em ?? '') <= agora()) return excecao('convite_invalido')
      const s = sessaoPorSid(a.p_session_id)
      if (s?.aal !== 'aal2' || !s.amr.some((m) => m.method === 'totp') || verificados(uid).length === 0)
        return excecao('mfa_required', '42501')
      linha.ativado_em = iso(agora())
      auditoria.push({ ator: uid, acao: 'fator_cadastrado' })
      return resp({ ok: true, ativado_em: linha.ativado_em, novo: true })
    },
    set_staff_role: (a) => {
      if (motivoDoPapel(a.p_actor, a.p_session_id, ['gestao']) !== null) return excecao('forbidden', '42501')
      const alvo = String(a.p_alvo)
      if (alvo === a.p_actor) return excecao('proprio_papel', '42501')
      const linha = papeis.get(alvo)
      if (linha?.revogado_em !== null) return excecao('staff_not_found', 'P0002')
      const antes = linha.papel
      const ehUltimaGestao = antes === 'gestao' && linha.ativado_em !== null && gestoesAtivas().length <= 1
      if (a.p_papel !== 'gestao' && ehUltimaGestao) return excecao('ultimo_gestor', '42501')
      if (a.p_papel === 'nenhum') linha.revogado_em = iso(agora())
      else linha.papel = a.p_papel as Papel
      if (a.p_papel !== antes) auditoria.push({ ator: String(a.p_actor), acao: 'papel_alterado' })
      return resp({ nome: linha.nome, antes, depois: a.p_papel })
    },
    staff_totp_check: (a) => {
      const uid = String(a.p_user_id)
      if (!sessaoValida(uid, a.p_session_id)) return excecao('not_authenticated', '28000')
      if (typeof a.p_falhou !== 'boolean') return excecao('invalid_input', '22023')
      if (papeis.get(uid)?.revogado_em !== null) return excecao('forbidden', '42501')
      const chave = `totp:${uid}|${String(Math.floor(agora() / 3600_000))}`
      let falhas = contadores.get(chave) ?? 0
      if (a.p_falhou) {
        falhas++
        contadores.set(chave, falhas)
        if (falhas === 10) auditoria.push({ ator: uid, acao: 'totp_falhas' })
      }
      return resp({ falhas, bloqueado: falhas >= 10, aguarde_s: falhas >= 10 ? 1200 : null })
    },
    lgpd_requests_list: (a) => {
      if (!sessaoValida(a.p_actor, a.p_session_id)) return excecao('not_authenticated', '28000')
      if (motivoDoPapel(a.p_actor, a.p_session_id, ['gestao']) !== null) return excecao('forbidden', '42501')
      const limite = Math.min(Math.max(Number(a.p_limite ?? 20), 1), 200)
      const antes = a.p_antes_de === null ? Infinity : Number(a.p_antes_de)
      const itens = pedidosLgpd
        .filter((p) => p.id < antes)
        .sort((x, y) => y.id - x.id)
        .slice(0, limite)
      return resp({
        itens: itens.map(({ protocolo, tipo, status, em }) => ({
          protocolo,
          tipo,
          status,
          em,
          prazo_ate: '2026-11-09',
        })),
        proximo_antes_de: itens.length === limite ? (itens.at(-1)?.id ?? null) : null,
      })
    },
  }

  const chamadasSql: { funcao: string; args: Readonly<Record<string, unknown>> }[] = []
  const rpc = vi.fn((funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql> => {
    chamadasSql.push({ funcao, args })
    const f = funcoes[funcao]
    return Promise.resolve(f === undefined ? excecao('funcao_desconhecida') : f(args))
  })

  function encerrarSessoes(alvo: SessaoAuth, escopo: string) {
    for (const s of sessoes) {
      if (s.uid !== alvo.uid) continue
      if (escopo === 'global' || (escopo === 'local' && s === alvo) || (escopo === 'others' && s !== alvo))
        s.ativa = false
    }
  }

  const auth = {
    signInWithPassword: vi.fn(({ email, password }: { email: string; password: string }) => {
      const u = porEmail(email)
      if (u?.senha !== password) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('invalid_credentials', 400) })
      }
      if (!u.confirmado) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('email_not_confirmed', 400) })
      }
      return Promise.resolve({ data: { user: { id: u.id }, session: novaSessao(u.id, 'password') }, error: null })
    }),
    verifyOtp: vi.fn(({ email, token, type }: { email: string; token: string; type: string }) => {
      const u = porEmail(email)
      if (u === undefined || type !== 'invite' || codigosDeConvite.get(email) !== token) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('otp_expired', 403) })
      }
      codigosDeConvite.delete(email)
      u.confirmado = true
      return Promise.resolve({ data: { user: { id: u.id }, session: novaSessao(u.id, 'otp') }, error: null })
    }),
    admin: {
      signOut: vi.fn((jwt: string, escopo: string) => {
        const t = tokens.get(jwt)
        // Como o Auth hospedado (experimento de 08/11): sessão já encerrada responde 400, sem código.
        if (t !== undefined && !t.sessao.ativa) return Promise.resolve({ data: null, error: { status: 400 } })
        if (t !== undefined) encerrarSessoes(t.sessao, escopo)
        return Promise.resolve({ data: null, error: null })
      }),
      updateUserById: vi.fn((id: string, { password }: { password: string }) => {
        const u = porId(id)
        if (u !== undefined) u.senha = password
        // Como o Auth hospedado (experimento de 08/11): trocar a senha pela API de administração encerra todas as
        // sessões da pessoa, inclusive a que fez o pedido.
        for (const s of sessoes) if (s.uid === id) s.ativa = false
        return Promise.resolve({ data: { user: { id } }, error: null })
      }),
      inviteUserByEmail: vi.fn((email: string) => {
        const existente = porEmail(email)
        if (existente?.confirmado === true) {
          return Promise.resolve({ data: { user: null }, error: erroDoAuth('email_exists', 422) })
        }
        const u = existente ?? {
          id: randomUUID(),
          email,
          senha: `sem-senha-${randomUUID()}`,
          confirmado: false,
          convidadoEm: null,
          criadoEm: agora(),
        }
        u.convidadoEm = agora()
        usuarios.set(u.id, u)
        codigosDeConvite.set(email, CODIGO_CONVITE)
        const user = { id: u.id, created_at: iso(u.criadoEm), invited_at: iso(u.convidadoEm) }
        return Promise.resolve({ data: { user }, error: null })
      }),
      deleteUser: vi.fn((id: string) => {
        usuarios.delete(id)
        for (const s of sessoes) if (s.uid === id) s.ativa = false
        return Promise.resolve({ data: { user: null }, error: null })
      }),
      mfa: {
        listFactors: vi.fn(({ userId }: { userId: string }) => {
          const lista = fatores
            .filter((f) => f.uid === userId)
            .map((f) => ({ id: f.id, factor_type: 'totp', status: f.status, friendly_name: 'Vai de Baly' }))
          return Promise.resolve({ data: { factors: lista }, error: null })
        }),
        deleteFactor: vi.fn(({ userId, id }: { userId: string; id: string }) => {
          const i = fatores.findIndex((f) => f.uid === userId && f.id === id)
          if (i >= 0) fatores.splice(i, 1)
          return Promise.resolve({ data: { id }, error: null })
        }),
      },
    },
  }

  /** O MFA do Auth em nome do dono do token (o `criarMfaDoUsuario` de verdade). */
  const mfaDoToken = (token: string) => ({
    enroll: vi.fn((parametros?: unknown) => {
      parametrosDoEnroll.push(parametros)
      const t = tokens.get(token)
      if (t?.sessao.ativa !== true) return Promise.resolve({ data: null, error: erroDoAuth('session_not_found', 403) })
      // Com fator verificado, o Auth exige aal2 para cadastrar outro (conferido no dev em 25/10: insufficient_aal).
      if (verificados(t.sessao.uid).length > 0 && t.sessao.aal === 'aal1') {
        return Promise.resolve({ data: null, error: erroDoAuth('insufficient_aal', 403) })
      }
      const fator: Fator = { id: randomUUID(), uid: t.sessao.uid, status: 'unverified' }
      fatores.push(fator)
      const totp = { qr_code: QR_SVG, secret: SEGREDO_TOTP, uri: URI_TOTP }
      return Promise.resolve({ data: { id: fator.id, type: 'totp', friendly_name: 'x', totp }, error: null })
    }),
    challengeAndVerify: vi.fn(({ factorId, code }: { factorId: string; code: string }) => {
      const t = tokens.get(token)
      if (t?.sessao.ativa !== true) return Promise.resolve({ data: null, error: erroDoAuth('session_not_found', 403) })
      const fator = fatores.find((f) => f.id === factorId && f.uid === t.sessao.uid)
      if (fator === undefined) return Promise.resolve({ data: null, error: erroDoAuth('mfa_factor_not_found', 404) })
      if (code !== TOTP_CERTO) return Promise.resolve({ data: null, error: erroDoAuth('mfa_verification_failed', 422) })
      fator.status = 'verified'
      const s = t.sessao
      s.aal = 'aal2'
      s.amr.push({ method: 'totp', timestamp: Math.floor(agora() / 1000) })
      // Como o Auth: o verify do TOTP apaga as outras sessões aal1 do mesmo usuário.
      for (const outra of sessoes) if (outra.uid === s.uid && outra !== s && outra.aal === 'aal1') outra.ativa = false
      return Promise.resolve({ data: { ...emitir(s), user: { id: s.uid } }, error: null })
    }),
  })
  const clientesMfa: ReturnType<typeof mfaDoToken>[] = []

  const getClaims = vi.fn((token: string) => {
    const t = tokens.get(token)
    if (t === undefined) return Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError' } })
    const claims = {
      iss: EMISSOR,
      sub: t.sessao.uid,
      session_id: t.sessao.sid,
      role: 'authenticated',
      aal: t.aal,
      amr: t.amr,
    }
    return Promise.resolve({ data: { claims }, error: null })
  })

  /** Leitura de `admin_roles` com a RLS de verdade: a própria linha, ou todas para a gestão com papel válido. */
  const dbUsuario = (token: string) => {
    const t = tokens.get(token)
    const consulta = (alvo: string) => ({
      maybeSingle: () => {
        const pode =
          t !== undefined && (alvo === t.sessao.uid || motivoDoPapel(t.sessao.uid, t.sessao.sid, ['gestao']) === null)
        const linha = pode ? papeis.get(alvo) : undefined
        const data =
          linha === undefined
            ? null
            : {
                papel: linha.papel,
                nome: linha.nome,
                ativado_em: linha.ativado_em,
                revogado_em: linha.revogado_em,
                convite_expira_em: linha.convite_expira_em,
              }
        return Promise.resolve({ data, error: null })
      },
    })
    const tabela = { select: () => ({ eq: (_coluna: string, valor: string) => consulta(valor) }) }
    return { from: (nome: string) => (nome === 'admin_roles' ? tabela : null) } as unknown as DbUsuario
  }

  const deps = {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: vi.fn<Dependencias['turnstile']>(({ token }) =>
      Promise.resolve(
        typeof token === 'string' && token !== ''
          ? ok(null)
          : { ok: false as const, erro: 'captcha_invalido' as const },
      ),
    ),
    conferirPapel: vi.fn<Dependencias['conferirPapel']>(criarConferidorDePapel({ rpc })),
    consumirLimite: vi.fn<Dependencias['consumirLimite']>(criarConsumidorDeLimite({ rpc }, () => sinais)),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>(
      criarRegistroDeAcesso(
        { rpc },
        () => cripto,
        () => sinais,
      ),
    ),
    sql: { rpc },
    auth: () => auth as unknown as AuthSessao,
    mfa: (_ip: unknown, token: string) => {
      const cliente = mfaDoToken(token)
      clientesMfa.push(cliente)
      return cliente as unknown as MfaDoUsuario
    },
    dbUsuario,
    falhou: vi.fn<NonNullable<Dependencias['falhou']>>(),
    cripto: () => cripto,
    sinais: () => sinais,
  } satisfies Dependencias

  // ── Preparação dos cenários ──────────────────────────────────────────────────────────────────────────────────

  function criarUsuario(email: string, opcoes: { confirmado?: boolean; senha?: string } = {}): string {
    const u: Usuario = {
      id: randomUUID(),
      email,
      senha: opcoes.senha ?? SENHA,
      confirmado: opcoes.confirmado ?? true,
      convidadoEm: null,
      criadoEm: agora(),
    }
    usuarios.set(u.id, u)
    return u.id
  }

  /** Pessoa da equipe já ativada (TOTP verificado), como depois de convidar → ativar → mfa. */
  function membro(email: string, papel: Papel, opcoes: { cpf?: string; semFator?: boolean } = {}): string {
    const uid = criarUsuario(email)
    papeis.set(uid, {
      papel,
      nome: `Pessoa ${papel}`,
      cpf_hash: cripto.hmacCpf(opcoes.cpf ?? '52998224725'),
      ativado_em: iso(agora()),
      revogado_em: null,
      convite_expira_em: null,
    })
    if (opcoes.semFator !== true) fatores.push({ id: randomUUID(), uid, status: 'verified' })
    return uid
  }

  /** Sessão pronta, sem passar pelo Auth: `aal2` = senha + TOTP. `criadaHaMs` envelhece a sessão (limite de 8 h). */
  function sessao(uid: string, aal: 'aal1' | 'aal2', criadaHaMs = 0): string {
    const emitido = novaSessao(uid, 'password', criadaHaMs)
    if (aal === 'aal1') return emitido.access_token
    const t = tokens.get(emitido.access_token)
    if (t === undefined) throw new Error('sessão de teste')
    t.sessao.aal = 'aal2'
    t.sessao.amr.push({ method: 'totp', timestamp: Math.floor((agora() - criadaHaMs) / 1000) })
    return emitir(t.sessao).access_token
  }

  function participante(email: string, cpf: string): string {
    const uid = criarUsuario(email)
    perfis.set(uid, { cpf_hash: cripto.hmacCpf(cpf) })
    return uid
  }

  return {
    deps,
    auth,
    cripto,
    usuarios,
    tokens,
    sessoes,
    fatores,
    papeis,
    perfis,
    pedidosLgpd,
    acessos,
    auditoria,
    controle,
    clientesMfa,
    chamadasSql,
    criarUsuario,
    membro,
    sessao,
    participante,
    porEmail,
    /** A sessão do Auth por trás de um token (para conferir se foi encerrada). */
    sessaoDoToken: (token: string) => tokens.get(token)?.sessao,
    funcoesChamadas: () => chamadasSql.map((c) => c.funcao),
  }
}

export type Equipe = ReturnType<typeof montarEquipe>

/** Roda a promessa avançando os relógios falsos (o tempo mínimo de 1 s do 1º passo). */
export async function semEsperar<T>(promessa: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync()
  return promessa
}
