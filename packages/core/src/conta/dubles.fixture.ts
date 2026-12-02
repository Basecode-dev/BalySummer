import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import type { AuthSessao } from '../db/authSessao.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import type { DbUsuario } from '../db/dbUsuario.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { criarConsumidorDeLimite } from '../nucleo/contadores.ts'
import { ok } from '../nucleo/erros.ts'
import type { Contexto, Dependencias } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'
import { nascidoAte } from './esquemas.ts'

/**
 * Dublê do Auth e das funções da `conta_v2` para os testes dos serviços da conta: um "banco" em memória com as
 * mesmas regras que os serviços dependem (pendente, contadores por janela, bloqueio, CPF único, sessão viva). As
 * regras do banco de verdade são provadas no pgTAP (S01-P*); aqui o alvo é o serviço.
 */

export const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
export const TURNSTILE = 'token-do-widget'
export const CPF_LIVRE = '12345678909'
export const CPF_IMPEDIDO = '11144477735'
export const CODIGO_CERTO = '1234567890'
export const CODIGO_ERRADO = '0000000000'
export const SENHA = 'senhaBoa123'

export function contexto(ip = '198.51.100.10'): Contexto {
  return { ip: criarIpConfiavel(ip), user_agent: 'teste/1.0', aparelho: 'aparelho-1' }
}

export function entradaCriar(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nome: 'Ana Teste Souza',
    cpf: CPF_LIVRE,
    nascimento: '1990-05-20',
    email: 'ana@teste.local',
    celular: '11987654821',
    senha: SENHA,
    aceite_termos: true,
    marketing: false,
    turnstile: TURNSTILE,
    ...extra,
  }
}

interface UsuarioFalso {
  id: string
  email: string
  senha: string
  confirmado: boolean
  criadoEm: number
}

interface SessaoFalsa {
  uid: string
  sid: string
  ativa: boolean
}

interface PendenteFalso {
  user_id: string
  email_hash: string
  cpf_hash: string
  dados_enc: string
  envios: number
  expira: number
}

interface PerfilFalso {
  nome: string
  cpf_hash: string
  cpf_enc: string
  nascimento: string
  telefone_enc: string | null
  uf: string | null
  /** S-27: o hash da busca da planilha pelo celular. */
  telefone_hash?: string | null
}

interface AvisoFalso {
  id: number
  uid: string
  tipo: string
  titulo: string
  texto: string
  lida: boolean
  em: string
  /** S-16: o link do aviso; ausente = o banco antes da rastreio_link (não manda a chave). */
  link?: string | null
  /** S-23: o protocolo do cupom do aviso; ausente = o banco antes da cupom_do_participante (não manda a chave). */
  cupom?: string | null
}

interface ErroFalso {
  name: string
  status: number
  code: string
  message: string
  /** Só no `weak_password` (`AuthWeakPasswordError`): `length`, `characters` ou `pwned` (HIBP). */
  reasons?: string[]
}

/** O erro do Auth para a senha recusada (S-29): `pwned` = senha vazada (HIBP). */
export function erroDeSenhaDoAuth(reasons: string[]): ErroFalso {
  return { name: 'AuthWeakPasswordError', status: 422, code: 'weak_password', message: 'senha fraca', reasons }
}

/** Um pedido LGPD do participante (S-01; S-10: liberação, download e resposta). */
export interface PedidoLgpdDaConta {
  id: number
  uid: string
  tipo: string
  status: string
  em: string
  executado_em?: string | null
  disponivel_ate?: string | null
  baixado_em?: string | null
  resposta_motivo?: string | null
}

export const protocoloLgpd = (id: number) => `LGPD-${String(id).padStart(6, '0')}`

const ORIGEM_DAS_JANELAS = Date.parse('2000-01-01T00:00:00-03:00')

function erroDoAuth(code: string, status: number): ErroFalso {
  return { name: 'AuthApiError', status, code, message: `mensagem do Auth (${code})` }
}

export function montarAmbiente() {
  const cripto = criarCripto(envDeTeste())
  const sinais = criarSinais(Buffer.alloc(32, 5).toString('base64'))

  const usuarios = new Map<string, UsuarioFalso>()
  const sessoes = new Map<string, SessaoFalsa>()
  const pendentes: PendenteFalso[] = []
  const perfis = new Map<string, PerfilFalso>()
  const contadores = new Map<string, number>()
  const falhasDeLogin = new Map<string, { falhas: number; ate: number | null }>()
  const impedidos = new Set([cripto.hmacCpf(CPF_IMPEDIDO)])
  const avisos: AvisoFalso[] = []
  const consentimentos: { uid: string; concedido: boolean; versao: string; em: string }[] = []
  const pedidosLgpd: PedidoLgpdDaConta[] = []
  /**
   * S-10: o que o `lgpd_meus_dados` devolve além do perfil (cupons, pontos, resgates…), por cima do padrão; os testes
   * põem aqui cifras de verdade ou estragadas. `null` numa chave = o banco mandou `null`.
   */
  const dadosDoTitular: Record<string, unknown> = {}
  /** As colunas e os filtros (`eq`) de cada leitura com RLS (o `select` do dbUsuario), na ordem. */
  const selecoes: { tabela: string; colunas: string; filtros: [string, unknown][]; limite: number | null }[] = []
  /**
   * Quem a RLS de `lgpd_requests` deixa ler a tabela inteira, como a política faz com a gestão (`private.papel`, aal2).
   * Para os outros, só as próprias linhas.
   */
  const rlsDaGestao = new Set<string>()
  const papeis = new Set<string>()
  /** Quem ainda não aceitou a versão vigente do regulamento e da privacidade (F5). */
  const termosPendentes = new Set<string>()
  /** e-mail + tipo → código válido (o que o e-mail levaria). */
  const codigos = new Map<string, string>()
  /** S-29: o próximo `signUp` ou `updateUserById` do Auth responde este erro (uma vez). */
  const controle: { erroNoSignUp: ErroFalso | null; erroNoUpdate: ErroFalso | null } = {
    erroNoSignUp: null,
    erroNoUpdate: null,
  }
  const chamadasSql: { funcao: string; args: Readonly<Record<string, unknown>> }[] = []

  const porId = (id: string) => [...usuarios.values()].find((u) => u.id === id)
  const sessaoValida = (uid: unknown, sid: unknown) =>
    [...sessoes.values()].some((s) => s.ativa && s.uid === uid && s.sid === sid)
  const avisar = (
    uid: string,
    tipo: string,
    titulo = tipo,
    texto = tipo,
    link?: string | null,
    cupom?: string | null,
  ) => {
    avisos.push({
      id: avisos.length + 1,
      uid,
      tipo,
      titulo,
      texto,
      lida: false,
      em: new Date().toISOString(),
      ...(link === undefined ? {} : { link }),
      ...(cupom === undefined ? {} : { cupom }),
    })
  }
  const novaSessao = (uid: string) => {
    const access_token = `acesso-${randomUUID()}`
    sessoes.set(access_token, { uid, sid: randomUUID(), ativa: true })
    return { access_token, refresh_token: `renova-${randomUUID()}`, expires_at: Math.floor(Date.now() / 1000) + 3600 }
  }
  const resp = (data: unknown): RespostaSql => ({ data, error: null })
  const excecao = (message: string, code = 'P0001'): RespostaSql => ({ data: null, error: { code, message } })
  const recusa = (motivo: string): RespostaSql => resp({ ok: false, motivo })
  const segundos = (janela: unknown) => Number(/^(\d+) seconds$/.exec(String(janela))?.[1] ?? NaN)
  const pendenteDe = (uid: string) => pendentes.find((p) => p.user_id === uid)

  const funcoes: Record<string, (a: Readonly<Record<string, unknown>>) => RespostaSql> = {
    cpf_impedido_srv: (a) => resp(impedidos.has(String(a.p_cpf_hash))),
    rate_hit_srv: (a) => {
      if (!/^[a-z_]+:[0-9a-f]{64}$/.test(String(a.p_chave))) return excecao('invalid_key', '22023')
      const janela = segundos(a.p_janela)
      const indice = Math.floor((Date.now() - ORIGEM_DAS_JANELAS) / (janela * 1000))
      const chave = `${String(a.p_chave)}|${String(indice)}`
      const total = (contadores.get(chave) ?? 0) + 1
      contadores.set(chave, total)
      return resp(total <= Number(a.p_limite))
    },
    signup_pending_status: (a) => {
      const p = pendentes.find((x) => x.email_hash === a.p_email_hash && x.expira > Date.now())
      if (p !== undefined && a.p_novo_envio === true) p.envios++
      return resp({ pendente: p !== undefined, envios: p?.envios ?? null })
    },
    signup_pending_save: (a) => {
      const u = porId(String(a.p_user_id))
      if (u === undefined || u.confirmado || u.criadoEm < Date.now() - 5 * 60_000) return recusa('usuario_invalido')
      if (impedidos.has(String(a.p_cpf_hash))) return recusa('cpf_impedido')
      if (String(a.p_nascimento) > nascidoAte(18)) return recusa('inelegivel')
      if (pendenteDe(u.id) !== undefined) return recusa('pendente_existente')
      const expira = Date.now() + 24 * 3600_000
      pendentes.push({
        user_id: u.id,
        email_hash: String(a.p_email_hash),
        cpf_hash: String(a.p_cpf_hash),
        dados_enc: String(a.p_dados_enc),
        envios: 1,
        expira,
      })
      return resp({ ok: true, expira_em: new Date(expira).toISOString() })
    },
    signup_pending_get: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const p = pendenteDe(String(a.p_user_id))
      if (p === undefined) return recusa('sem_pendente')
      // Como a função do banco (conta_v2): e-mail ainda não confirmado no Auth, depois o pendente vencido.
      if (porId(String(a.p_user_id))?.confirmado !== true) return recusa('email_nao_confirmado')
      if (p.expira <= Date.now()) return recusa('cadastro_expirado')
      return resp({ ok: true, dados_enc: p.dados_enc, cpf_hash: p.cpf_hash })
    },
    create_profile: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const uid = String(a.p_user_id)
      const p = pendenteDe(uid)
      if (p === undefined) return recusa('sem_pendente')
      if (p.cpf_hash !== a.p_cpf_hash) return recusa('cpf_divergente')
      if (papeis.has(uid)) return recusa('conta_equipe')
      const dona = [...perfis.entries()].find(([, perfil]) => perfil.cpf_hash === a.p_cpf_hash)?.[0]
      if (dona !== undefined) {
        avisar(dona, 'cpf_tentativa')
        return recusa('cpf_indisponivel')
      }
      perfis.set(uid, {
        nome: String(a.p_nome),
        cpf_hash: p.cpf_hash,
        cpf_enc: String(a.p_cpf_enc),
        nascimento: String(a.p_nascimento),
        telefone_enc: typeof a.p_telefone_enc === 'string' ? a.p_telefone_enc : null,
        uf: typeof a.p_uf === 'string' ? a.p_uf : null,
      })
      pendentes.splice(pendentes.indexOf(p), 1)
      return resp({ ok: true })
    },
    // S-27: o hash da busca pelo celular, gravado pelo serviço na sessão do participante (só com celular).
    profile_phone_hash_set: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const perfil = perfis.get(String(a.p_user_id))
      const celular = perfil?.telefone_enc ?? null
      if (perfil === undefined || celular === null || celular !== a.p_telefone_enc) {
        return resp({ ok: true, gravado: false })
      }
      perfil.telefone_hash = String(a.p_hash)
      return resp({ ok: true, gravado: true })
    },
    login_check_srv: (a) => {
      const b = falhasDeLogin.get(String(a.p_chave))
      const ate = b?.ate ?? null
      return resp(
        ate !== null && ate > Date.now() ? { bloqueado: true, ate: new Date(ate).toISOString() } : { bloqueado: false },
      )
    },
    login_fail_srv: (a) => {
      const b = falhasDeLogin.get(String(a.p_chave)) ?? { falhas: 0, ate: null }
      b.falhas++
      if (b.falhas >= 5 && b.ate === null) b.ate = Date.now() + 15 * 60_000
      falhasDeLogin.set(String(a.p_chave), b)
      const ate = b.ate === null ? null : new Date(b.ate).toISOString()
      return resp({ bloqueado: b.ate !== null, ate, falhas: b.falhas })
    },
    login_alerta_srv: (a) => {
      const u = usuarios.get(String(a.p_email))
      if (u === undefined || !perfis.has(u.id)) return resp({ avisado: false })
      // Como no banco: no máximo um aviso por hora por titular.
      const hora = Math.floor(Date.now() / 3600_000)
      if (contadores.has(`alerta_login:${u.id}|${String(hora)}`)) return resp({ avisado: false })
      contadores.set(`alerta_login:${u.id}|${String(hora)}`, 1)
      avisar(u.id, 'login_tentativas')
      return resp({ avisado: true })
    },
    account_summary: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const perfil = perfis.get(String(a.p_user_id))
      if (perfil === undefined) return excecao('profile_not_found', '42501')
      const naoLidas = avisos.filter((x) => x.uid === a.p_user_id && !x.lida).length
      return resp({
        nome: perfil.nome,
        saldo: 0,
        nao_lidas: naoLidas,
        em_analise: 0,
        total_cupons: 0,
        total_resgates: 0,
        termos_pendentes: termosPendentes.has(String(a.p_user_id)),
      })
    },
    accept_terms: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const ipHash = a.p_ip_hash
      if (ipHash !== null && (typeof ipHash !== 'string' || !/^[0-9a-f]{64}$/.test(ipHash))) {
        return excecao('invalid_input', '22023')
      }
      const uid = String(a.p_user_id)
      if (!perfis.has(uid)) return excecao('profile_not_found', '42501')
      const gravados = termosPendentes.delete(uid) ? 2 : 0
      return resp({ ok: true, termos_pendentes: false, gravados })
    },
    aviso_senha_alterada: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      if (perfis.has(String(a.p_user_id))) avisar(String(a.p_user_id), 'senha_alterada')
      return resp({ ok: true })
    },
    profile_read: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const uid = String(a.p_user_id)
      const perfil = perfis.get(uid)
      const u = porId(uid)
      if (perfil === undefined || u === undefined) return excecao('profile_not_found', '42501')
      const ultimo = consentimentos.filter((c) => c.uid === uid).at(-1)
      return resp({
        nome: perfil.nome,
        cpf_enc: perfil.cpf_enc,
        nascimento: perfil.nascimento,
        telefone_enc: perfil.telefone_enc,
        email: u.email,
        email_confirmado_em: u.confirmado ? new Date().toISOString() : null,
        marketing: ultimo === undefined ? null : { concedido: ultimo.concedido, versao: ultimo.versao, em: ultimo.em },
      })
    },
    consent_set: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const uid = String(a.p_user_id)
      const ultimo = consentimentos.filter((c) => c.uid === uid).at(-1)
      if (ultimo !== undefined && ultimo.concedido === a.p_concedido) {
        return resp({ ok: true, gravado: false, concedido: ultimo.concedido, versao: ultimo.versao, em: ultimo.em })
      }
      const novo = { uid, concedido: a.p_concedido === true, versao: '1.0', em: new Date().toISOString() }
      consentimentos.push(novo)
      return resp({ ok: true, gravado: true, concedido: novo.concedido, versao: novo.versao, em: novo.em })
    },
    lgpd_request_create: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const uid = String(a.p_user_id)
      let pedido = pedidosLgpd.find((p) => p.uid === uid && p.tipo === a.p_tipo && p.status === 'pendente')
      const novo = pedido === undefined
      if (pedido === undefined) {
        pedido = {
          id: pedidosLgpd.length + 123,
          uid,
          tipo: String(a.p_tipo),
          status: 'pendente',
          em: new Date().toISOString(),
        }
        pedidosLgpd.push(pedido)
        avisar(uid, 'lgpd_pedido')
      }
      const protocolo = `LGPD-${String(pedido.id).padStart(6, '0')}`
      return resp({ ok: true, protocolo, tipo: pedido.tipo, prazo_ate: '2026-11-09', novo })
    },
    // S-10 (lgpd_gestao): o titular baixa o próprio pedido de acesso liberado e no prazo; 5 por dia (recusa devolvida).
    lgpd_meus_dados: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const uid = String(a.p_user_id)
      const perfil = perfis.get(uid)
      const u = porId(uid)
      if (perfil === undefined || u === undefined) return excecao('profile_not_found', '42501')
      const pedido = pedidosLgpd.find((p) => protocoloLgpd(p.id) === a.p_protocolo && p.uid === uid)
      if (pedido === undefined) return excecao('lgpd_request_not_found', 'P0002')
      if (pedido.tipo !== 'acesso') return excecao('lgpd_wrong_type')
      if (pedido.status !== 'executado' || typeof pedido.disponivel_ate !== 'string') {
        return excecao('lgpd_request_not_released')
      }
      if (Date.parse(pedido.disponivel_ate) <= Date.now()) return excecao('lgpd_download_expired')
      const chave = `lgpd_baixar:${uid}|${String(Math.floor(Date.now() / 86_400_000))}`
      const total = (contadores.get(chave) ?? 0) + 1
      contadores.set(chave, total)
      if (total > 5) return recusa('rate_limited')
      pedido.baixado_em ??= new Date().toISOString()
      const agora = new Date().toISOString()
      return resp({
        ok: true,
        protocolo: protocoloLgpd(pedido.id),
        gerado_em: agora,
        dados: {
          perfil: {
            nome: perfil.nome,
            cpf_enc: perfil.cpf_enc,
            nascimento: perfil.nascimento,
            telefone_enc: perfil.telefone_enc,
            uf: perfil.uf,
            email: u.email,
            email_confirmado_em: agora,
            criado_em: agora,
            endereco_enc: null,
            endereco_em: null,
          },
          consentimentos: consentimentos
            .filter((c) => c.uid === uid)
            .map(({ concedido, versao, em }) => ({ tipo: 'marketing', versao, concedido, em })),
          cupons: [],
          pontos: [],
          saldo: { saldo: 0, acumulado: 0, resgatado: 0 },
          resgates: [],
          avisos: avisos
            .filter((x) => x.uid === uid)
            .map(({ tipo, titulo, texto, lida, em }) => ({ tipo, titulo, texto, lida, em })),
          pedidos_lgpd: pedidosLgpd
            .filter((p) => p.uid === uid)
            .map((p) => ({
              protocolo: protocoloLgpd(p.id),
              tipo: p.tipo,
              status: p.status,
              em: p.em,
              executado_em: p.executado_em ?? null,
              disponivel_ate: p.disponivel_ate ?? null,
              resposta_motivo: p.resposta_motivo ?? null,
            })),
          ...dadosDoTitular,
        },
      })
    },
    notifications_list: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const limite = Math.min(Math.max(Number(a.p_limite ?? 20), 1), 50)
      const antes = a.p_antes_de === null ? Infinity : Number(a.p_antes_de)
      const meus = avisos.filter((x) => x.uid === a.p_user_id)
      const itens = meus
        .filter((x) => x.id < antes)
        .sort((x, y) => y.id - x.id)
        .slice(0, limite)
      return resp({
        itens: itens.map(({ id, tipo, titulo, texto, lida, em, link, cupom }) => ({
          id,
          tipo,
          titulo,
          texto,
          lida,
          em,
          ...(link === undefined ? {} : { link }),
          ...(cupom === undefined ? {} : { cupom }),
        })),
        proximo_antes_de: itens.length === limite ? (itens.at(-1)?.id ?? null) : null,
        nao_lidas: meus.filter((x) => !x.lida).length,
      })
    },
    mark_notifications_read: (a) => {
      if (!sessaoValida(a.p_user_id, a.p_session_id)) return excecao('not_authenticated', '28000')
      const ate = a.p_ate_id === null ? Infinity : Number(a.p_ate_id)
      let marcadas = 0
      for (const x of avisos) {
        if (x.uid === a.p_user_id && !x.lida && x.id <= ate) {
          x.lida = true
          marcadas++
        }
      }
      return resp({ marcadas })
    },
  }

  const rpc = vi.fn((funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql> => {
    chamadasSql.push({ funcao, args })
    const f = funcoes[funcao]
    return Promise.resolve(f === undefined ? excecao('funcao_desconhecida') : f(args))
  })

  const auth = {
    signUp: vi.fn(({ email, password }: { email: string; password: string }) => {
      const erro = controle.erroNoSignUp
      if (erro !== null) {
        controle.erroNoSignUp = null
        return Promise.resolve({ data: { user: null, session: null }, error: erro })
      }
      const existente = usuarios.get(email)
      if (existente?.confirmado === true) {
        // Confirmação ligada: o Auth não revela que o e-mail existe (usuário fictício, sem identidades).
        const ficticio = { id: randomUUID(), identities: [], created_at: new Date().toISOString() }
        return Promise.resolve({ data: { user: ficticio, session: null }, error: null })
      }
      const u = existente ?? { id: randomUUID(), email, senha: password, confirmado: false, criadoEm: Date.now() }
      usuarios.set(email, u)
      codigos.set(`${email}|signup`, CODIGO_CERTO)
      const user = { id: u.id, identities: [{}], created_at: new Date(u.criadoEm).toISOString() }
      return Promise.resolve({ data: { user, session: null }, error: null })
    }),
    verifyOtp: vi.fn(({ email, token, type }: { email: string; token: string; type: string }) => {
      const u = usuarios.get(email)
      if (u === undefined || codigos.get(`${email}|${type}`) !== token) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('otp_expired', 403) })
      }
      codigos.delete(`${email}|${type}`)
      u.confirmado = true
      return Promise.resolve({ data: { user: { id: u.id }, session: novaSessao(u.id) }, error: null })
    }),
    resend: vi.fn(({ email }: { email: string }) => {
      if (usuarios.has(email)) codigos.set(`${email}|signup`, CODIGO_CERTO)
      return Promise.resolve({ data: { user: null, session: null }, error: null })
    }),
    resetPasswordForEmail: vi.fn((email: string) => {
      if (usuarios.has(email)) codigos.set(`${email}|recovery`, CODIGO_CERTO)
      return Promise.resolve({ data: {}, error: null })
    }),
    signInWithPassword: vi.fn(({ email, password }: { email: string; password: string }) => {
      const u = usuarios.get(email)
      if (u?.senha !== password) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('invalid_credentials', 400) })
      }
      if (!u.confirmado) {
        return Promise.resolve({ data: { user: null, session: null }, error: erroDoAuth('email_not_confirmed', 400) })
      }
      return Promise.resolve({ data: { user: { id: u.id }, session: novaSessao(u.id) }, error: null })
    }),
    admin: {
      deleteUser: vi.fn((id: string) => {
        const u = porId(id)
        if (u !== undefined) usuarios.delete(u.email)
        for (const s of sessoes.values()) if (s.uid === id) s.ativa = false
        return Promise.resolve({ data: { user: null }, error: null })
      }),
      // A reautenticação (S-10: `conta baixar-lgpd`) lê o e-mail da própria conta, nunca um vindo do cliente.
      getUserById: vi.fn((id: string) => {
        const u = porId(id)
        return Promise.resolve(
          u === undefined
            ? { data: { user: null }, error: erroDoAuth('user_not_found', 404) }
            : { data: { user: { id: u.id, email: u.email } }, error: null },
        )
      }),
      signOut: vi.fn((jwt: string, escopo: string) => {
        const atual = sessoes.get(jwt)
        // Como o Auth hospedado (experimento de 08/11): sessão já encerrada responde 400, sem código.
        if (atual !== undefined && !atual.ativa) return Promise.resolve({ data: null, error: { status: 400 } })
        if (atual !== undefined) {
          for (const s of sessoes.values()) {
            if (escopo === 'global' ? s.uid === atual.uid : s === atual) s.ativa = false
          }
        }
        return Promise.resolve({ data: null, error: null })
      }),
      updateUserById: vi.fn((id: string, { password }: { password: string }) => {
        const erro = controle.erroNoUpdate
        if (erro !== null) {
          controle.erroNoUpdate = null
          return Promise.resolve({ data: { user: null }, error: erro })
        }
        const u = porId(id)
        if (u !== undefined) u.senha = password
        // Como o Auth hospedado (experimento de 08/11): trocar a senha pela API de administração encerra todas as
        // sessões da pessoa, inclusive a que fez o pedido.
        for (const s of sessoes.values()) if (s.uid === id) s.ativa = false
        return Promise.resolve({ data: { user: { id } }, error: null })
      }),
    },
  }

  const getClaims = vi.fn((token: string) => {
    const s = sessoes.get(token)
    if (s === undefined) return Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError' } })
    const claims = { iss: EMISSOR, sub: s.uid, session_id: s.sid, role: 'authenticated', aal: 'aal1', amr: [] }
    return Promise.resolve({ data: { claims }, error: null })
  })

  const deps = {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: vi.fn<Dependencias['turnstile']>(({ token }) =>
      Promise.resolve(
        typeof token === 'string' && token !== ''
          ? ok(null)
          : { ok: false as const, erro: 'captcha_invalido' as const },
      ),
    ),
    conferirPapel: vi.fn<Dependencias['conferirPapel']>(() => Promise.resolve(ok(null))),
    // O consumidor de verdade, sobre o rate_hit_srv dublado: os contadores do hook `limite` também contam.
    consumirLimite: vi.fn<Dependencias['consumirLimite']>(criarConsumidorDeLimite({ rpc }, () => sinais)),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>(() => Promise.resolve(true)),
    sql: { rpc },
    auth: () => auth as unknown as AuthSessao,
    // Leitura com RLS: só os pedidos LGPD do dono do token (a única tabela que a conta lê assim); quem está em
    // `rlsDaGestao` lê todos, como a política faz com a gestão. `eq` filtra de verdade (e fica em `selecoes`).
    dbUsuario: (token: string) => {
      const uid = sessoes.get(token)?.uid
      const visiveis = pedidosLgpd
        .filter((p) => p.uid === uid || (uid !== undefined && rlsDaGestao.has(uid)))
        .sort((x, y) => y.id - x.id)
      let colunas = ''
      const filtros: [string, unknown][] = []
      const consulta = {
        select: (c: string) => {
          colunas = c
          return consulta
        },
        eq: (coluna: string, valor: unknown) => {
          filtros.push([coluna, valor])
          return consulta
        },
        order: () => consulta,
        limit: (n: number) => {
          selecoes.push({ tabela: 'lgpd_requests', colunas, filtros: [...filtros], limite: n })
          const linhas = visiveis
            .filter((p) => filtros.every(([coluna, valor]) => coluna === 'user_id' && p.uid === valor))
            .map((p) => ({
              protocolo: protocoloLgpd(p.id),
              tipo: p.tipo,
              status: p.status,
              at: p.em,
              // S-10: colunas do GRANT novo (lgpd_gestao)
              executado_em: p.executado_em ?? null,
              disponivel_ate: p.disponivel_ate ?? null,
              baixado_em: p.baixado_em ?? null,
              resposta_motivo: p.resposta_motivo ?? null,
            }))
          return Promise.resolve({ data: linhas.slice(0, n), error: null })
        },
      }
      // A própria linha de `admin_roles` (RLS: cada pessoa lê a sua), para a regra da senha da equipe na redefinição.
      const equipe = {
        select: () => equipe,
        eq: () => equipe,
        maybeSingle: () =>
          Promise.resolve({ data: uid !== undefined && papeis.has(uid) ? { papel: 'auditor' } : null, error: null }),
      }
      const tabelas: Readonly<Record<string, unknown>> = { lgpd_requests: consulta, admin_roles: equipe }
      return { from: (tabela: string) => tabelas[tabela] ?? null } as unknown as DbUsuario
    },
    falhou: vi.fn<NonNullable<Dependencias['falhou']>>(),
    cripto: () => cripto,
    sinais: () => sinais,
  } satisfies Dependencias

  return {
    deps,
    auth,
    cripto,
    sinais,
    usuarios,
    sessoes,
    pendentes,
    perfis,
    avisos,
    consentimentos,
    pedidosLgpd,
    dadosDoTitular,
    selecoes,
    rlsDaGestao,
    papeis,
    termosPendentes,
    codigos,
    controle,
    chamadasSql,
    avisar,
    /** Chamadas a funções SQL (sem as de leitura de sessão), na ordem. */
    funcoesChamadas: () => chamadasSql.map((c) => c.funcao),
  }
}

export type Ambiente = ReturnType<typeof montarAmbiente>

/** Roda a promessa avançando os relógios falsos (o tempo mínimo de 1 s das ações de Auth). */
export async function semEsperar<T>(promessa: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync()
  return promessa
}
