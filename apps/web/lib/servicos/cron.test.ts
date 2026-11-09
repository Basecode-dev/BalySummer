import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type * as Conta from '@baly/core/conta'
import type * as Cupom from '@baly/core/cupom'
import type * as Db from '@baly/core/db'
import type * as Email from '@baly/core/email'

/**
 * Rotas do Vercel Cron (P-137) pelas próprias rotas (`app/api/cron/<job>/route.ts`): sem token ou com token errado →
 * 401; sem `CRON_SECRET` (ou curto) → 503, falha fechado; com o token certo → chama o serviço do core e responde só
 * contagens. Os serviços e o ambiente do núcleo são dublados: nada fala com o Supabase.
 */
type Job = (deps: unknown, opcoes: unknown) => Promise<unknown>

const d = vi.hoisted(() => ({
  limparFotos: vi.fn<Job>(),
  limparPendentes: vi.fn<Job>(),
  enviarEmailsPendentes: vi.fn<Job>(),
  criarTransporteSmtp: vi.fn((config: unknown) => ({ config, enviar: vi.fn() })),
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
vi.mock('@baly/core/email', async (original) => ({
  ...(await original<typeof Email>()),
  enviarEmailsPendentes: d.enviarEmailsPendentes,
}))
vi.mock('@baly/core/email/smtp', () => ({ criarTransporteSmtp: d.criarTransporteSmtp }))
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
const RESULTADO_DOS_EMAILS = {
  situacao: 'executado',
  reservados: 3,
  enviados: 2,
  falhas: 1,
  desistidos: 0,
  devolvidos: 0,
  ignorados: 0,
  nao_marcados: 0,
}
const SMTP = {
  SMTP_USER: 'resend',
  SMTP_PASS: 're_ChaveFicticia_123456789',
  SMTP_ADMIN_EMAIL: 'naoresponda@baly.test',
  SMTP_SENDER_NAME: 'Baly Energia Boa Sempre Volta',
} as const

async function rotas() {
  const fotos = await import('@/app/api/cron/limpar-fotos/route')
  const pendentes = await import('@/app/api/cron/limpar-pendentes/route')
  const emails = await import('@/app/api/cron/enviar-emails/route')
  return { fotos, pendentes, emails }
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
  d.enviarEmailsPendentes.mockReset().mockResolvedValue(RESULTADO_DOS_EMAILS)
  d.criarTransporteSmtp.mockClear()
  for (const nome of Object.keys(SMTP)) vi.stubEnv(nome, undefined)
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
    const { fotos, pendentes, emails } = await rotas()
    for (const r of [
      await fotos.GET(pedido('/api/cron/limpar-fotos', autorizacao)),
      await pendentes.GET(pedido('/api/cron/limpar-pendentes', autorizacao)),
      await emails.GET(pedido('/api/cron/enviar-emails', autorizacao)),
    ]) {
      expect(r.status).toBe(401)
      expect(await corpo(r)).toEqual({ ok: false })
      expect(r.headers.get('cache-control')).toBe('no-store')
    }
    expect(d.limparFotos).not.toHaveBeenCalled()
    expect(d.limparPendentes).not.toHaveBeenCalled()
    expect(d.enviarEmailsPendentes).not.toHaveBeenCalled()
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

describe('rota do cron: enviar-emails (resgate_confirmado)', () => {
  test('sem SMTP (dev): o job roda sem transporte e responde smtp_nao_configurado, só com números', async () => {
    d.enviarEmailsPendentes.mockResolvedValue({
      ...RESULTADO_DOS_EMAILS,
      situacao: 'smtp_nao_configurado',
      reservados: 0,
    })
    const { emails } = await rotas()
    const r = await emails.GET(pedido('/api/cron/enviar-emails', CERTO))
    expect(r.status).toBe(200)
    const { ok, job, situacao, ...contagens } = await corpo(r)
    expect([ok, job, situacao]).toEqual([true, 'enviar-emails', 'smtp_nao_configurado'])
    for (const valor of Object.values(contagens)) expect(typeof valor).toBe('number')
    const [deps, opcoes] = d.enviarEmailsPendentes.mock.calls[0] ?? []
    expect(opcoes).toEqual({ limite: 20 })
    expect(deps).toMatchObject({ transporte: null })
    expect(d.criarTransporteSmtp).not.toHaveBeenCalled()
  })

  test('com as quatro variáveis: o transporte da Resend (587, STARTTLS) com o usuário resend e o remetente', async () => {
    for (const [nome, valor] of Object.entries(SMTP)) vi.stubEnv(nome, valor)
    const { emails } = await rotas()
    const r = await emails.GET(pedido('/api/cron/enviar-emails', CERTO))
    expect(await corpo(r)).toEqual({ ok: true, job: 'enviar-emails', ...RESULTADO_DOS_EMAILS })
    expect(d.criarTransporteSmtp).toHaveBeenCalledWith({
      provedor: 'resend',
      host: 'smtp.resend.com',
      porta: 587,
      usuario: SMTP.SMTP_USER,
      senha: SMTP.SMTP_PASS,
      remetente: SMTP.SMTP_ADMIN_EMAIL,
      remetenteNome: SMTP.SMTP_SENDER_NAME,
    })
    const [deps] = d.enviarEmailsPendentes.mock.calls[0] ?? []
    expect(deps).toMatchObject({ transporte: { config: { porta: 587 } } })
  })

  // 09/11: com SMTP_PROVEDOR=google, o e-mail do resgate sai pelo Google Workspace da Baly (a Resend fica de reserva).
  test('com o Google escolhido: o transporte do Google, com a conta e a senha de app dele', async () => {
    const google = {
      SMTP_PROVEDOR: 'google',
      SMTP_HOST_GOOGLE: 'smtp-relay.gmail.com',
      SMTP_USER_GOOGLE: 'nao-responda@baly.test',
      SMTP_PASS_GOOGLE: 'abcdefghijklmnop',
      SMTP_ADMIN_EMAIL_GOOGLE: 'nao-responda@baly.test',
    }
    for (const [nome, valor] of Object.entries({ ...SMTP, ...google })) vi.stubEnv(nome, valor)
    const { emails } = await rotas()
    const r = await emails.GET(pedido('/api/cron/enviar-emails', CERTO))
    expect(await corpo(r)).toEqual({ ok: true, job: 'enviar-emails', ...RESULTADO_DOS_EMAILS })
    expect(d.criarTransporteSmtp).toHaveBeenCalledWith({
      provedor: 'google',
      host: 'smtp-relay.gmail.com',
      porta: 587,
      usuario: google.SMTP_USER_GOOGLE,
      senha: google.SMTP_PASS_GOOGLE,
      remetente: google.SMTP_ADMIN_EMAIL_GOOGLE,
      remetenteNome: SMTP.SMTP_SENDER_NAME,
    })
  })

  test('SMTP pela metade → 500, a fila não é tocada e o registro leva só os nomes (nunca a senha)', async () => {
    vi.stubEnv('SMTP_USER', SMTP.SMTP_USER)
    vi.stubEnv('SMTP_PASS', SMTP.SMTP_PASS)
    const { emails } = await rotas()
    const r = await emails.GET(pedido('/api/cron/enviar-emails', CERTO))
    expect(r.status).toBe(500)
    expect(await corpo(r)).toEqual({ ok: false })
    expect(d.enviarEmailsPendentes).not.toHaveBeenCalled()
    const registros = JSON.stringify(d.registrarFalha.mock.calls)
    expect(registros).toContain('SMTP_ADMIN_EMAIL')
    expect(registros).not.toContain(SMTP.SMTP_PASS)
  })
})

describe('rotas do cron: forma', () => {
  test('só GET, no runtime Node, dinâmicas e com tempo máximo', async () => {
    const { fotos, pendentes, emails } = await rotas()
    for (const rota of [fotos, pendentes, emails] as Record<string, unknown>[]) {
      expect(rota).toMatchObject({ runtime: 'nodejs', dynamic: 'force-dynamic', maxDuration: 60 })
      expect(Object.keys(rota).filter((nome) => /^[A-Z]+$/.test(nome))).toEqual(['GET'])
    }
  })

  test('o proxy não intercepta /api/cron (matcher só /app e /admin)', async () => {
    const { config } = await import('@/proxy')
    expect(config.matcher).toEqual(['/app/:path*', '/admin/:path*'])
  })
})
