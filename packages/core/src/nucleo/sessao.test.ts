import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { criarVerificadorDeSessao } from './sessao.ts'
import type { VerificadorJwt } from './sessao.ts'

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const TOKEN = 'cabecalho.carga.assinatura'

function claimsValidas(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: EMISSOR,
    sub: randomUUID(),
    session_id: randomUUID(),
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: 'password', timestamp: 1_790_000_000 }],
    exp: 1_790_003_600,
    is_anonymous: false,
    email: 'pessoa@teste.local',
    user_metadata: { papel: 'gestao' },
    ...extra,
  }
}

function espiao(claims: unknown) {
  return vi.fn<VerificadorJwt['getClaims']>(() => Promise.resolve({ data: { claims }, error: null }))
}

function comClaims(claims: unknown): VerificadorJwt {
  return { getClaims: espiao(claims) }
}

describe('SessaoVerificada a partir de getClaims()', () => {
  test('traz só user_id, session_id, aal e amr das claims verificadas', async () => {
    const claims = claimsValidas({
      aal: 'aal2',
      amr: [
        { method: 'totp', timestamp: 1 },
        { method: 'password', timestamp: 0 },
      ],
    })
    const r = await criarVerificadorDeSessao(comClaims(claims), { emissor: EMISSOR })(TOKEN)
    expect(r).toEqual({
      ok: true,
      dados: {
        user_id: claims.sub,
        session_id: claims.session_id,
        aal: 'aal2',
        amr: [
          { method: 'totp', timestamp: 1 },
          { method: 'password', timestamp: 0 },
        ],
      },
    })
    expect(r.ok && Object.isFrozen(r.dados)).toBe(true)
  })

  test('nunca leva user_metadata, e-mail ou outra claim para a sessão (autorização nunca por user_metadata)', async () => {
    const r = await criarVerificadorDeSessao(comClaims(claimsValidas()), { emissor: EMISSOR })(TOKEN)
    expect(r.ok && Object.keys(r.dados).sort()).toEqual(['aal', 'amr', 'session_id', 'user_id'])
  })

  test('token vazio não chega ao getClaims (ele leria a sessão guardada do cliente)', async () => {
    const getClaims = espiao(claimsValidas())
    const r = await criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR })('')
    expect(r).toEqual({ ok: false, erro: 'nao_autenticado' })
    expect(getClaims).not.toHaveBeenCalled()
  })

  test('token inválido, vencido ou com assinatura errada → sessao_encerrada', async () => {
    const auth: VerificadorJwt = {
      getClaims: () =>
        Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError', message: 'Invalid JWT signature' } }),
    }
    expect(await criarVerificadorDeSessao(auth, { emissor: EMISSOR })(TOKEN)).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
  })

  test('Auth fora do ar ao buscar as chaves públicas → servico_pausado, não "entre de novo"', async () => {
    const auth: VerificadorJwt = {
      getClaims: () =>
        Promise.resolve({ data: null, error: { name: 'AuthRetryableFetchError', message: 'fetch failed' } }),
    }
    expect(await criarVerificadorDeSessao(auth, { emissor: EMISSOR })(TOKEN)).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
  })

  test.each([
    ['sem session_id', { session_id: undefined }],
    ['session_id que não é uuid', { session_id: 'abc' }],
    ['sub que não é uuid', { sub: 'service_role' }],
    ['papel anon', { role: 'anon' }],
    ['papel service_role', { role: 'service_role' }],
    ['login anônimo', { is_anonymous: true }],
    ['aal desconhecido', { aal: 'aal3' }],
    ['amr malformado', { amr: 'password' }],
    ['emissor de outro projeto', { iss: 'https://zzzzzzzzzz9999999999.supabase.co/auth/v1' }],
  ])('%s → sessao_encerrada', async (_caso, extra) => {
    const r = await criarVerificadorDeSessao(comClaims(claimsValidas(extra)), { emissor: EMISSOR })(TOKEN)
    expect(r).toEqual({ ok: false, erro: 'sessao_encerrada' })
  })

  test('token absurdamente grande é recusado sem verificar', async () => {
    const getClaims = espiao(claimsValidas())
    const r = await criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR })('x'.repeat(20_000))
    expect(r).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(getClaims).not.toHaveBeenCalled()
  })
})
