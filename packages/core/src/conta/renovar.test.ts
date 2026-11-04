import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { contexto, montarAmbiente } from './dubles.fixture.ts'
import type { Ambiente } from './dubles.fixture.ts'
import { conta } from './index.ts'

/**
 * `conta renovar` (arquitetura do apps/web §2): a borda do site troca o refresh token do cookie por uma sessão nova
 * quando o access token está para vencer. O Auth (dublado aqui) decide se a sessão ainda vale; o serviço confere o
 * token novo pela mesma `getClaims` de qualquer outro e nunca o devolve sem verificar.
 */

const CTX = contexto('198.51.100.20')
const REFRESH = 'renova-token-velho-123'

let amb: Ambiente

interface ErroDoAuthFalso {
  name: string
  status?: number
  code?: string
  message: string
}

type RespostaDoRefresh =
  | { data: { user: { id: string }; session: Record<string, unknown> }; error: null }
  | { data: { user: null; session: null }; error: ErroDoAuthFalso | null }

const refreshSession = vi.fn<(pedido: { refresh_token: string }) => Promise<RespostaDoRefresh>>()

/** Uma sessão nova "emitida pelo Auth": o token passa a valer na `getClaims` do dublê. */
function sessaoNova(uid = randomUUID()) {
  const access_token = `acesso-${randomUUID()}`
  amb.sessoes.set(access_token, { uid, sid: randomUUID(), ativa: true })
  return { access_token, refresh_token: `renova-${randomUUID()}`, expires_at: 1_900_000_000, expires_in: 3600 }
}

function recusaDoAuth(erro: ErroDoAuthFalso): Promise<RespostaDoRefresh> {
  return Promise.resolve({ data: { user: null, session: null }, error: erro })
}

const renovar = (entrada: unknown, deps = amb.deps) => conta.renovar(deps, { entrada, ctx: CTX })

beforeEach(() => {
  amb = montarAmbiente()
  refreshSession.mockReset()
  Object.assign(amb.auth, { refreshSession })
})

describe('conta renovar', () => {
  test('token novo: devolve a sessão nova (verificada) e chama o Auth com o refresh token e o IP do contexto', async () => {
    const nova = sessaoNova()
    refreshSession.mockResolvedValue({ data: { user: { id: 'u' }, session: nova }, error: null })
    const auth = vi.fn(amb.deps.auth)

    const r = await renovar({ refresh_token: REFRESH }, { ...amb.deps, auth })

    expect(r).toEqual({
      ok: true,
      dados: {
        sessao: { access_token: nova.access_token, refresh_token: nova.refresh_token, expira_em: nova.expires_at },
      },
    })
    expect(refreshSession).toHaveBeenCalledWith({ refresh_token: REFRESH })
    // Sb-Forwarded-For: o cliente do Auth nasce com o IP confiável desta chamada.
    expect(auth).toHaveBeenCalledWith(CTX.ip)
    // Sem Turnstile (o usuário não vê a renovação) e sem função SQL: quem decide é o Auth.
    expect(amb.deps.turnstile).not.toHaveBeenCalled()
    expect(amb.funcoesChamadas()).toEqual([])
  })

  test.each([
    ['refresh token já trocado ou revogado (sair, troca de senha)', 'refresh_token_not_found', 400],
    ['refresh token reusado fora da janela', 'refresh_token_already_used', 400],
    ['sessão apagada no Auth', 'session_not_found', 404],
  ])('sessão revogada (%s) → sessao_encerrada', async (_caso, code, status) => {
    refreshSession.mockReturnValue(recusaDoAuth({ name: 'AuthApiError', status, code, message: `ecoa ${REFRESH}` }))
    expect(await renovar({ refresh_token: REFRESH })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    // Recusa conhecida: nada a registrar (e nunca a mensagem do Auth, que pode ecoar o token).
    expect(amb.deps.falhou).not.toHaveBeenCalled()
  })

  test('erro desconhecido do Auth → sessao_encerrada, registrado só com status e código', async () => {
    refreshSession.mockReturnValue(
      recusaDoAuth({ name: 'AuthApiError', status: 400, code: 'algo_novo', message: `ecoa ${REFRESH}` }),
    )
    expect(await renovar({ refresh_token: REFRESH })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    const registros = JSON.stringify(amb.deps.falhou.mock.calls)
    expect(registros).toContain('refreshSession: 400 algo_novo')
    expect(registros).not.toContain(REFRESH)
  })

  test.each([
    ['5xx do Auth', { name: 'AuthApiError', status: 503, code: 'unexpected_failure', message: 'x' }],
    ['Auth fora do ar (sem resposta)', { name: 'AuthRetryableFetchError', status: 0, message: 'x' }],
  ])('%s → servico_pausado', async (_caso, erro) => {
    refreshSession.mockReturnValue(recusaDoAuth(erro))
    expect(await renovar({ refresh_token: REFRESH })).toEqual({ ok: false, erro: 'servico_pausado' })
  })

  test('Auth limitando (429) → limite_excedido', async () => {
    refreshSession.mockReturnValue(
      recusaDoAuth({ name: 'AuthApiError', status: 429, code: 'over_request_rate_limit', message: 'x' }),
    )
    expect(await renovar({ refresh_token: REFRESH })).toEqual({ ok: false, erro: 'limite_excedido' })
  })

  test.each([
    ['sem o refresh token', {}],
    ['refresh token vazio', { refresh_token: '' }],
    ['refresh token com espaço', { refresh_token: 'abc def ghi jkl' }],
    ['refresh token enorme', { refresh_token: 'a'.repeat(600) }],
    ['refresh token que não é texto', { refresh_token: 12345678 }],
    ['campo a mais (o cliente nunca manda user_id)', { refresh_token: REFRESH, user_id: randomUUID() }],
  ])('entrada inválida (%s) → entrada_invalida, sem chamar o Auth', async (_caso, entrada) => {
    const r = await renovar(entrada)
    expect(r.ok).toBe(false)
    expect(r.ok ? null : r.erro).toBe('entrada_invalida')
    expect(refreshSession).not.toHaveBeenCalled()
  })

  test('sem sessão na resposta do Auth → sessao_encerrada', async () => {
    refreshSession.mockResolvedValue({ data: { user: null, session: null }, error: null })
    expect(await renovar({ refresh_token: REFRESH })).toEqual({ ok: false, erro: 'sessao_encerrada' })
  })

  test('token novo que não passa na getClaims: a sessão nova é encerrada e nada sai (erro_interno)', async () => {
    const forjado = { access_token: 'nao-verifica', refresh_token: 'r2', expires_at: 1_900_000_000 }
    refreshSession.mockResolvedValue({ data: { user: { id: 'u' }, session: forjado }, error: null })
    const r = await renovar({ refresh_token: REFRESH })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(amb.auth.admin.signOut).toHaveBeenCalledWith('nao-verifica', 'local')
  })
})
