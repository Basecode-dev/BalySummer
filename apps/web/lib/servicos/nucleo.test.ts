import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type * as Config from '@baly/core/config'

/**
 * `origemDoSupabase()`: a origem que a CSP da borda e a página do cupom usam (a foto só vai para ela). O ambiente do
 * núcleo é dublado (nenhuma variável de verdade); cada teste importa o módulo de novo (o núcleo é um por instância).
 */
const d = vi.hoisted(() => {
  const estado: { env: Record<string, unknown>; lancar: boolean } = { env: {}, lancar: false }
  return estado
})
const smtp = vi.hoisted(() => ({
  criarTransporteSmtp: vi.fn((config: unknown) => ({ config, enviar: vi.fn() })),
  dependenciasPadrao: vi.fn(() => ({ sql: {} })),
}))

vi.mock('@baly/core/config', async (original) => ({
  // `lerConfigSmtp` de verdade: as variáveis do SMTP vêm da fonte que cada teste passa.
  ...(await original<typeof Config>()),
  carregarEnvApi: () => {
    if (d.lancar) throw new Error('EnvInvalidoError')
    return d.env
  },
}))
vi.mock('@baly/core/email/smtp', () => ({ criarTransporteSmtp: smtp.criarTransporteSmtp }))
vi.mock('@baly/core/cupom', () => ({ criarArmazemDeFotos: vi.fn(), criarServicosDoCupom: vi.fn() }))
vi.mock('@baly/core/db', () => ({ criarDbAdmin: () => ({ storage: {} }) }))
// S-23: o que cada fábrica devolveu, para conferir que as leituras recebem o mesmo assinador da moderação.
const fotos = vi.hoisted(() => {
  const assinadores: object[] = []
  const leituras: object[] = []
  return {
    assinadores,
    leituras,
    criarAssinadorDeFotos: vi.fn(() => {
      const assinador = { urlDeLeitura: vi.fn() }
      assinadores.push(assinador)
      return assinador
    }),
    criarServicosDasLeituras: vi.fn(() => {
      const servicos = { cupom: vi.fn() }
      leituras.push(servicos)
      return servicos
    }),
  }
})
vi.mock('@baly/core/leituras', () => ({
  criarConsultarCep: vi.fn(),
  criarLeiturasPublicas: vi.fn(),
  criarLeitorPublico: vi.fn(),
  criarServicosDasLeituras: fotos.criarServicosDasLeituras,
}))
vi.mock('@baly/core/moderacao', () => ({
  criarAssinadorDeFotos: fotos.criarAssinadorDeFotos,
  criarServicosDaModeracao: vi.fn(),
}))
vi.mock('@baly/core/nucleo', () => ({ dependenciasPadrao: smtp.dependenciasPadrao, hashesDoContextoPadrao: vi.fn() }))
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
  smtp.criarTransporteSmtp.mockClear()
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

/**
 * S-10: o e-mail da exclusão LGPD sai direto do serviço (antes de o e-mail da conta ser trocado no Auth), pelo mesmo
 * SMTP do cron (`SMTP_PROVEDOR`). Sem SMTP configurado (dev), a fábrica devolve `null` e o serviço segue sem enviar;
 * com a configuração inválida, também `null`, e o registro leva só os nomes das variáveis (nunca os valores).
 */
describe('transporte de e-mail das dependências (S-10)', () => {
  const RESEND = {
    SMTP_USER: 'resend',
    SMTP_PASS: 're_ChaveFicticia_123456789',
    SMTP_ADMIN_EMAIL: 'naoresponda@baly.test',
    SMTP_SENDER_NAME: 'Baly Energia Boa Sempre Volta',
  } as const

  async function fabrica(fonte: Record<string, string | undefined>) {
    const { fabricaDeEmail } = await import('./nucleo.ts')
    return fabricaDeEmail(fonte)
  }

  test('sem nenhuma variável do SMTP (dev): null, sem montar transporte nem registrar', async () => {
    const escrito = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    expect((await fabrica({}))()).toBeNull()
    expect(smtp.criarTransporteSmtp).not.toHaveBeenCalled()
    expect(escrito).not.toHaveBeenCalled()
    escrito.mockRestore()
  })

  test('configurado: um transporte novo por chamada, com a configuração lida do ambiente', async () => {
    const criar = await fabrica(RESEND)
    const primeiro = criar()
    const segundo = criar()
    expect(primeiro).not.toBeNull()
    expect(segundo).not.toBe(primeiro)
    expect(smtp.criarTransporteSmtp).toHaveBeenCalledTimes(2)
    expect(smtp.criarTransporteSmtp.mock.calls[0]?.[0]).toMatchObject({
      provedor: 'resend',
      remetente: 'naoresponda@baly.test',
    })
  })

  test('configuração incompleta: null, e o registro só com os nomes das variáveis', async () => {
    const escrito = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    const semSenha = { ...RESEND, SMTP_PASS: '' }
    expect((await fabrica(semSenha))()).toBeNull()
    expect(smtp.criarTransporteSmtp).not.toHaveBeenCalled()
    const texto = escrito.mock.calls.map((c) => String(c[0])).join('')
    expect(texto).toContain('SMTP_PASS')
    expect(texto).not.toContain('naoresponda@baly.test')
    escrito.mockRestore()
  })

  test('o transporte que lança na montagem vira null (a exclusão não trava)', async () => {
    const escrito = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    smtp.criarTransporteSmtp.mockImplementationOnce(() => {
      throw new TypeError('porta inválida para re_ChaveFicticia_123456789')
    })
    expect((await fabrica(RESEND))()).toBeNull()
    const texto = escrito.mock.calls.map((c) => String(c[0])).join('')
    expect(texto).toContain('TypeError')
    expect(texto).not.toContain('re_ChaveFicticia')
    escrito.mockRestore()
  })

  test('S-23: as leituras do participante recebem o assinador de 60 s do Storage do cliente secreto', async () => {
    d.env = { modo: 'ligado', SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' }
    fotos.criarAssinadorDeFotos.mockClear()
    fotos.criarServicosDasLeituras.mockClear()
    fotos.assinadores.length = 0
    fotos.leituras.length = 0
    const { nucleo } = await import('./nucleo.ts')
    const { leituras } = nucleo()
    // Um assinador só, o mesmo da moderação.
    expect(fotos.assinadores).toHaveLength(1)
    expect(fotos.criarServicosDasLeituras).toHaveBeenCalledExactlyOnceWith({ fotos: fotos.assinadores[0] })
    expect(leituras).toBe(fotos.leituras[0])
  })

  test('o núcleo do site liga a fábrica nas dependências dos serviços', async () => {
    d.env = { modo: 'ligado', SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' }
    const { nucleo } = await import('./nucleo.ts')
    expect(typeof nucleo().deps.email).toBe('function')
  })
})
