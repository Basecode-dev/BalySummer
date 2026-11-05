import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { criarConsumidorDeLimite } from '../nucleo/contadores.ts'
import { criarConferidorDePapel } from '../nucleo/papel.ts'
import type { Contexto, Dependencias, Papel, RegistroDeFalha } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'

/**
 * Dublê do Auth e das funções SQL da S-07 para os testes dos serviços: sessões por token, papéis da equipe (`aal2`),
 * contadores do `rate_hit_srv`, o bloqueio do login (`login_check_srv`/`login_fail_srv`) e respostas configuráveis
 * por função. As regras de verdade do banco são provadas no pgTAP da frente B; aqui o alvo é o serviço.
 */

export const PROJETO = 'https://abcdefghij0123456789.supabase.co'
export const EMISSOR = `${PROJETO}/auth/v1`
export const TURNSTILE = 'token-do-widget'
export const SENHA = 'senhaBoa123'
export const EMAIL = 'ana.souza@teste.local'

export function contexto(ip = '198.51.100.30'): Contexto {
  return { ip: criarIpConfiavel(ip), user_agent: 'teste/1.0', aparelho: 'aparelho-resgate' }
}

export const ENDERECO = {
  cep: '01310-100',
  logradouro: 'Avenida Paulista',
  numero: '1578',
  complemento: 'Apto 12',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  uf: 'SP',
} as const

interface Conta {
  readonly uid: string
  readonly sid: string
  readonly aal: 'aal1' | 'aal2'
  readonly token: string
}

type Resposta = (args: Readonly<Record<string, unknown>>) => RespostaSql

const erro = (message: string, code = 'P0001'): RespostaSql => ({ data: null, error: { code, message } })

export function montarResgate() {
  const cripto = criarCripto(envDeTeste())
  const sinais = criarSinais(Buffer.alloc(32, 7).toString('base64'))
  const tokens = new Map<string, Conta>()
  const papeis = new Map<string, readonly Papel[]>()
  const contadores = new Map<string, number>()
  const bloqueios = new Map<string, number>()
  const respostas = new Map<string, Resposta>()
  const chamadas: { funcao: string; args: Readonly<Record<string, unknown>> }[] = []
  const acessos: string[] = []
  const registros: RegistroDeFalha[] = []
  const signIns: { email: string; password: string }[] = []
  const signOuts: { token: string; escopo: string }[] = []
  const controle = { senha: SENHA, email: EMAIL, falharSignOut: false }

  function conta(aal: 'aal1' | 'aal2', papel?: Papel): Conta {
    const nova = { uid: randomUUID(), sid: randomUUID(), aal, token: `acesso-${randomUUID()}` }
    tokens.set(nova.token, nova)
    if (papel !== undefined) papeis.set(nova.uid, [papel])
    return nova
  }

  const participante = conta('aal1')
  const logistica = conta('aal2', 'logistica')
  const auditor = conta('aal2', 'auditor')
  const gestao = conta('aal2', 'gestao')
  const leitura = conta('aal2', 'leitura')

  const getClaims = (jwt: string) => {
    const c = tokens.get(jwt)
    if (c === undefined) return Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError' } })
    const claims = { iss: EMISSOR, sub: c.uid, session_id: c.sid, role: 'authenticated', aal: c.aal, amr: [] }
    return Promise.resolve({ data: { claims }, error: null })
  }

  const BLOQUEIO_EM = 5
  const rpc = vi.fn((funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql> => {
    chamadas.push({ funcao, args })
    if (funcao === 'papel_srv') {
      const tem = (papeis.get(String(args.p_user_id)) ?? []).some((p) => (args.p_papeis as Papel[]).includes(p))
      return Promise.resolve({ data: tem ? { ok: true } : { ok: false, motivo: 'forbidden' }, error: null })
    }
    if (funcao === 'rate_hit_srv') {
      const chave = String(args.p_chave)
      const total = (contadores.get(chave) ?? 0) + 1
      contadores.set(chave, total)
      return Promise.resolve({ data: total <= Number(args.p_limite), error: null })
    }
    if (funcao === 'login_check_srv' || funcao === 'login_fail_srv') {
      const chave = String(args.p_chave)
      const falhas = (bloqueios.get(chave) ?? 0) + (funcao === 'login_fail_srv' ? 1 : 0)
      bloqueios.set(chave, falhas)
      const bloqueado = falhas >= BLOQUEIO_EM
      const ate = bloqueado ? new Date(Date.now() + 900_000).toISOString() : null
      return Promise.resolve({ data: { bloqueado, ate }, error: null })
    }
    const resposta = respostas.get(funcao)
    return Promise.resolve(resposta === undefined ? erro('function_not_mocked', '42883') : resposta(args))
  })

  const auth = {
    signInWithPassword: vi.fn(({ email, password }: { email: string; password: string }) => {
      signIns.push({ email, password })
      if (email !== controle.email || password !== controle.senha) {
        return Promise.resolve({
          data: { session: null, user: null },
          error: { name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: `senha ${password}` },
        })
      }
      const access_token = `nova-${randomUUID()}`
      return Promise.resolve({
        data: {
          session: { access_token, refresh_token: `renova-${randomUUID()}`, expires_in: 3600 },
          user: { id: participante.uid, email },
        },
        error: null,
      })
    }),
    admin: {
      signOut: vi.fn((token: string, escopo: string) => {
        signOuts.push({ token, escopo })
        return Promise.resolve({
          data: null,
          error: controle.falharSignOut ? { name: 'AuthApiError', status: 500, code: 'unexpected_failure' } : null,
        })
      }),
      getUserById: vi.fn((uid: string) =>
        Promise.resolve(
          uid === participante.uid
            ? { data: { user: { id: uid, email: controle.email } }, error: null }
            : { data: { user: null }, error: { name: 'AuthApiError', status: 404, code: 'user_not_found' } },
        ),
      ),
    },
  }

  const sql = { rpc }
  const deps: Dependencias = {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: vi.fn<Dependencias['turnstile']>(({ token }) =>
      Promise.resolve(token === TURNSTILE ? { ok: true, dados: null } : { ok: false, erro: 'captcha_invalido' }),
    ),
    conferirPapel: criarConferidorDePapel(sql),
    consumirLimite: criarConsumidorDeLimite(sql, () => sinais),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>((_sessao, _ctx, rota) => {
      acessos.push(rota)
      return Promise.resolve(true)
    }),
    sql,
    auth: () => auth as never,
    dbUsuario: () => {
      throw new Error('o dbUsuario não é usado nos serviços do resgate')
    },
    falhou: (registro) => {
      registros.push(registro)
    },
    cripto: () => cripto,
    sinais: () => sinais,
    urlDaImagemDoPremio: (caminho) => urlPublicaDaImagemDoPremio(PROJETO, caminho),
  }

  return {
    deps,
    cripto,
    sinais,
    participante,
    logistica,
    auditor,
    gestao,
    leitura,
    chamadas,
    acessos,
    registros,
    signIns,
    signOuts,
    controle,
    auth,
    /** Resposta de uma função SQL; `erro(...)` para exceção, `{ok:false, motivo}` para recusa devolvida. */
    responder(funcao: string, resposta: Resposta) {
      respostas.set(funcao, resposta)
    },
    lancar(funcao: string, codigo: string, sqlstate = 'P0001') {
      respostas.set(funcao, () => erro(codigo, sqlstate))
    },
    chamadasDe(funcao: string) {
      return chamadas.filter((c) => c.funcao === funcao)
    },
  }
}
