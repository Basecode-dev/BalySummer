import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type * as Conta from '@baly/core/conta'
import type * as Cupom from '@baly/core/cupom'
import type * as Db from '@baly/core/db'

/**
 * Rotas do Vercel Cron (P-137) pelas próprias rotas (`app/api/cron/<job>/route.ts`): sem token ou com token errado →
 * 401; sem `CRON_SECRET` (ou curto) → 503, falha fechado; com o token certo → chama o serviço do core e responde só
 * contagens. Os serviços e o ambiente do núcleo são dublados: nada fala com o Supabase.
 */
type Job = (deps: unknown, opcoes: unknown) => Promise<unknown>

const d = vi.hoisted(() => ({
  limparFotos: vi.fn<Job>(),
  limparPendentes: vi.fn<Job>(),
  registrarFalha: vi.fn(),
  rpc: vi.fn(),
  storage: { from: vi.fn() },
  admin: { getUserById: vi.fn(), deleteUser: vi.fn() },
}))

vi.mock('@baly/core/cupom', async (original) => ({
  ...(await original<typeof Cupom>()),
  limparFotos: d.limparFotos,
}))
vi.mock('@baly/core/conta', async (original) => ({
  ...(await original<typeof Conta>()),
  limparPendentes: d.limparPendentes,
}))
vi.mock('@baly/core/db', async (original) => ({
  ...(await original<typeof Db>()),
  criarDbAdmin: () => ({ rpc: d.rpc, storage: d.storage }),
  criarClienteAdmin: () => ({ auth: { admin: d.admin } }),
}))
vi.mock('./nucleo.ts', () => ({
  nucleo: () => ({ env: { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_SECRET_KEY: 'x' } }),
  registrarFalha: d.registrarFalha,
  origemDoSupabase: () => null,
}))

const SEGREDO = 'f'.repeat(64)
const CERTO = `Bearer ${SEGREDO}`

const RESULTADO_DAS_FOTOS = {
  ensaio: false,
  encontrados: 7,
  por_motivo: { original_processado: 5, original_vencido: 1, foto_orfa: 1 },
  ignorados: 1,
  apagados: 6,
  falhas: 1,
  marcados: 6,
  nao_marcados: 0,
}
const RESULTADO_DOS_PENDENTES = { encontrados: 4, apagados: 2, poupados: 1, falhas: 1 }

async function rotas() {
  const fotos = await import('@/app/api/cron/limpar-fotos/route')
  const pendentes = await import('@/app/api/cron/limpar-pendentes/route')
  return { fotos, pendentes }
}

function pedido(caminho: string, autorizacao?: string): Request {
  const headers = new Headers()
  if (autorizacao !== undefined) headers.set('authorization', autorizacao)
  return new Request(`https://vaidebaly.test${caminho}`, { headers })
}

async function corpo(resposta: Response): Promise<Record<string, unknown>> {
  return (await resposta.json()) as Record<string, unknown>
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SEGREDO)
  d.limparFotos.mockReset().mockResolvedValue({ ok: true, dados: RESULTADO_DAS_FOTOS })
  d.limparPendentes.mockReset().mockResolvedValue(RESULTADO_DOS_PENDENTES)
  d.registrarFalha.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('rotas do cron: autorização', () => {
  test.each([
    ['sem Authorization', undefined],
    ['token errado do mesmo tamanho', `Bearer ${'e'.repeat(64)}`],
    ['o segredo sem o "Bearer "', SEGREDO],
    ['"bearer" minúsculo', `bearer ${SEGREDO}`],
    ['outro esquema', `Basic ${SEGREDO}`],
    ['o segredo com sobra', `${CERTO}x`],
    ['vazio', ''],
  ])('%s → 401, sem rodar o job', async (_caso, autorizacao) => {
    const { fotos, pendentes } = await rotas()
    for (const r of [
      await fotos.GET(pedido('/api/cron/limpar-fotos', autorizacao)),
      await pendentes.GET(pedido('/api/cron/limpar-pendentes', autorizacao)),
    ]) {
      expect(r.status).toBe(401)
      expect(await corpo(r)).toEqual({ ok: false })
      expect(r.headers.get('cache-control')).toBe('no-store')
    }
    expect(d.limparFotos).not.toHaveBeenCalled()
    expect(d.limparPendentes).not.toHaveBeenCalled()
  })

  test('sem CRON_SECRET → 503 (falha fechado), mesmo com um Bearer qualquer; o segredo não vai ao registro', async () => {
    vi.stubEnv('CRON_SECRET', undefined)
    const { fotos, pendentes } = await rotas()
    const r1 = await fotos.GET(pedido('/api/cron/limpar-fotos', 'Bearer undefined'))
    const r2 = await pendentes.GET(pedido('/api/cron/limpar-pendentes', 'Bearer '))
    expect([r1.status, r2.status]).toEqual([503, 503])
    expect(await corpo(r1)).toEqual({ ok: false })
    expect(d.limparFotos).not.toHaveBeenCalled()
    expect(d.limparPendentes).not.toHaveBeenCalled()
    expect(d.registrarFalha).toHaveBeenCalledWith(
      expect.objectContaining({ servico: 'cron.limpar-fotos', detalhe: 'CRON_SECRET ausente ou curto' }),
    )
  })

  test('CRON_SECRET com menos de 32 caracteres → 503, mesmo com o cabeçalho igual a ele', async () => {
    vi.stubEnv('CRON_SECRET', 'curto-demais')
    const { fotos } = await rotas()
    const r = await fotos.GET(pedido('/api/cron/limpar-fotos', 'Bearer curto-demais'))
    expect(r.status).toBe(503)
    expect(d.limparFotos).not.toHaveBeenCalled()
  })
})

describe('rotas do cron: com o token certo', () => {
  test('limpar-fotos chama o serviço (1000 itens, de verdade) e responde só as contagens', async () => {
    const { fotos } = await rotas()
    const r = await fotos.GET(pedido('/api/cron/limpar-fotos?limite=1&ensaiar=1', CERTO))
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await corpo(r)).toEqual({
      ok: true,
      job: 'limpar-fotos',
      encontrados: 7,
      apagados: 6,
      falhas: 1,
      marcados: 6,
      nao_marcados: 0,
      ignorados: 1,
    })
    // A query string não é lida: o limite e o modo são os da rota.
    expect(d.limparFotos).toHaveBeenCalledTimes(1)
    const [deps, opcoes] = d.limparFotos.mock.calls[0] ?? []
    expect(opcoes).toEqual({ limite: 1000, ensaiar: false })
    expect(deps).toMatchObject({ storage: d.storage })
  })

  test('limpar-pendentes chama o serviço (100 por execução, sem ensaio) e responde só as contagens', async () => {
    const { pendentes } = await rotas()
    const r = await pendentes.GET(pedido('/api/cron/limpar-pendentes', CERTO))
    expect(r.status).toBe(200)
    expect(await corpo(r)).toEqual({
      ok: true,
      job: 'limpar-pendentes',
      encontrados: 4,
      apagados: 2,
      poupados: 1,
      falhas: 1,
    })
    const [deps, opcoes] = d.limparPendentes.mock.calls[0] ?? []
    expect(opcoes).toEqual({ limite: 100 })
    expect(deps).toMatchObject({ admin: d.admin })
  })

  test('a resposta só tem números: campos a mais do serviço (caminho, e-mail, id) não saem', async () => {
    d.limparFotos.mockResolvedValue({
      ok: true,
      dados: { ...RESULTADO_DAS_FOTOS, path: 'aaaa/bbbb.jpg', bucket: 'cupons-upload' },
    })
    d.limparPendentes.mockResolvedValue({ ...RESULTADO_DOS_PENDENTES, usuarios: ['id'], email: 'x@teste.local' })
    const { fotos, pendentes } = await rotas()
    for (const r of [
      await fotos.GET(pedido('/api/cron/limpar-fotos', CERTO)),
      await pendentes.GET(pedido('/api/cron/limpar-pendentes', CERTO)),
    ]) {
      const { ok, job, ...contagens } = await corpo(r)
      expect([ok, typeof job]).toEqual([true, 'string'])
      for (const valor of Object.values(contagens)) expect(typeof valor).toBe('number')
    }
  })

  test('limpar-fotos com falha da lista → 500 { ok: false }, registrada só com o código', async () => {
    d.limparFotos.mockResolvedValue({ ok: false, erro: 'erro_interno' })
    const { fotos } = await rotas()
    const r = await fotos.GET(pedido('/api/cron/limpar-fotos', CERTO))
    expect(r.status).toBe(500)
    expect(await corpo(r)).toEqual({ ok: false })
    expect(d.registrarFalha).toHaveBeenCalledWith({
      servico: 'cron.limpar-fotos',
      etapa: 'execucao',
      detalhe: 'FalhaDoJob erro_interno',
    })
  })

  test('limpar-pendentes que lança → 500; só o SQLSTATE vai ao registro, nunca outra mensagem', async () => {
    d.limparPendentes.mockRejectedValueOnce(new Error('signup_pending_expired: sqlstate PGRST202'))
    const { pendentes } = await rotas()
    const r = await pendentes.GET(pedido('/api/cron/limpar-pendentes', CERTO))
    expect(r.status).toBe(500)
    expect(d.registrarFalha).toHaveBeenLastCalledWith(
      expect.objectContaining({ detalhe: 'Error signup_pending_expired: sqlstate PGRST202' }),
    )
    d.limparPendentes.mockRejectedValueOnce(new Error('falhou para pessoa@teste.local'))
    const r2 = await pendentes.GET(pedido('/api/cron/limpar-pendentes', CERTO))
    expect(r2.status).toBe(500)
    expect(d.registrarFalha).toHaveBeenLastCalledWith(expect.objectContaining({ detalhe: 'Error' }))
  })
})

describe('rotas do cron: forma', () => {
  test('só GET, no runtime Node, dinâmicas e com tempo máximo', async () => {
    const { fotos, pendentes } = await rotas()
    for (const rota of [fotos, pendentes] as Record<string, unknown>[]) {
      expect(rota).toMatchObject({ runtime: 'nodejs', dynamic: 'force-dynamic', maxDuration: 60 })
      expect(Object.keys(rota).filter((nome) => /^[A-Z]+$/.test(nome))).toEqual(['GET'])
    }
  })

  test('o proxy não intercepta /api/cron (matcher só /app e /admin)', async () => {
    const { config } = await import('@/proxy')
    expect(config.matcher).toEqual(['/app/:path*', '/admin/:path*'])
  })
})
