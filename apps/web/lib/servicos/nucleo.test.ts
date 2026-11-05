import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

/**
 * `origemDoSupabase()`: a origem que a CSP da borda e a página do cupom usam (a foto só vai para ela). O ambiente do
 * núcleo é dublado (nenhuma variável de verdade); cada teste importa o módulo de novo (o núcleo é um por instância).
 */
const d = vi.hoisted(() => {
  const estado: { env: Record<string, unknown>; lancar: boolean } = { env: {}, lancar: false }
  return estado
})

vi.mock('@baly/core/config', () => ({
  carregarEnvApi: () => {
    if (d.lancar) throw new Error('EnvInvalidoError')
    return d.env
  },
}))
vi.mock('@baly/core/cupom', () => ({ criarArmazemDeFotos: vi.fn(), criarServicosDoCupom: vi.fn() }))
vi.mock('@baly/core/db', () => ({ criarDbAdmin: () => ({ storage: {} }) }))
vi.mock('@baly/core/leituras', () => ({
  criarConsultarCep: vi.fn(),
  criarLeiturasPublicas: vi.fn(),
  criarLeitorPublico: vi.fn(),
}))
vi.mock('@baly/core/moderacao', () => ({ criarAssinadorDeFotos: vi.fn(), criarServicosDaModeracao: vi.fn() }))
vi.mock('@baly/core/nucleo', () => ({ dependenciasPadrao: vi.fn(), hashesDoContextoPadrao: vi.fn() }))
vi.mock('@baly/core/resgate', () => ({
  criarArmazemDeImagensDoPremio: vi.fn(),
  criarServicosDaImagemDoPremio: vi.fn(),
}))

async function origem(): Promise<string | null> {
  const { origemDoSupabase } = await import('./nucleo.ts')
  return origemDoSupabase()
}

beforeEach(() => {
  vi.resetModules()
  d.lancar = false
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('origem do Supabase do projeto', () => {
  test('projeto ligado: a URL HTTPS do projeto', async () => {
    d.env = { modo: 'ligado', SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' }
    expect(await origem()).toBe('https://abcdefghijklmnopqrst.supabase.co')
  })

  test('pilha local (BALY_MODO=local): o loopback', async () => {
    d.env = { modo: 'local', SUPABASE_URL: 'http://127.0.0.1:54321' }
    expect(await origem()).toBe('http://127.0.0.1:54321')
  })

  test('loopback na Vercel → null', async () => {
    vi.stubEnv('VERCEL', '1')
    d.env = { modo: 'local', SUPABASE_URL: 'http://127.0.0.1:54321' }
    expect(await origem()).toBeNull()
  })

  test('loopback fora do modo local → null', async () => {
    d.env = { modo: 'ligado', SUPABASE_URL: 'http://127.0.0.1:54321' }
    expect(await origem()).toBeNull()
  })

  test('ambiente inválido → null (sem exceção)', async () => {
    d.lancar = true
    expect(await origem()).toBeNull()
  })
})
