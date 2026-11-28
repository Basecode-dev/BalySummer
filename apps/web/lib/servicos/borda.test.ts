import { NextRequest } from 'next/server'
import type { NextResponse } from 'next/server'
import { describe, expect, test, vi } from 'vitest'
import { areaDaRota, LIMIAR_DE_RENOVACAO_S, segundosAteVencer, tratarBorda } from './borda.ts'
import type { DependenciasDaBorda, Renovar } from './borda.ts'

const AGORA = Date.parse('2026-11-04T12:00:00Z')
const AGORA_S = AGORA / 1000
const NONCE = 'bm9uY2UtZGUtdGVzdGUtMTIz'
const SUPABASE = 'https://abcdefghij0123456789.supabase.co'
const APARELHO = '0b9c6f2e-4a1d-4c3b-9d2e-1f0a7b6c5d4e'
const NOVO_APARELHO = '7d3c2b1a-0f9e-4d8c-b7a6-5e4d3c2b1a0f'

/** JWT com o `exp` pedido (a borda só lê o `exp`, sem verificar: quem verifica é o serviço). */
function jwt(expS: number, marca = 'x'): string {
  const parte = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${parte({ alg: 'ES256', typ: 'JWT' })}.${parte({ exp: expS, sub: marca })}.assinatura`
}

const NOVA = { access_token: jwt(AGORA_S + 3600, 'nova'), refresh_token: 'renova-nova', expira_em: AGORA_S + 3600 }

function dependencias(
  renovar: Renovar = () => Promise.resolve({ ok: true, dados: { sessao: NOVA } }),
  naVercel = false,
) {
  const mock = vi.fn(renovar)
  const deps: DependenciasDaBorda = {
    naVercel,
    desenvolvimento: false,
    origemSupabase: () => SUPABASE,
    agoraMs: () => AGORA,
    nonce: () => NONCE,
    aparelho: () => NOVO_APARELHO,
    renovar: mock,
  }
  return { deps, renovar: mock }
}

function pedido(
  caminho: string,
  {
    metodo = 'GET',
    cookies = {},
    cabecalhos = {},
  }: { metodo?: string; cookies?: Record<string, string>; cabecalhos?: Record<string, string> } = {},
) {
  const cookie = Object.entries(cookies)
    .map(([nome, valor]) => `${nome}=${valor}`)
    .join('; ')
  return new NextRequest(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: { ...(cookie === '' ? {} : { cookie }), ...cabecalhos },
  })
}

/** Cabeçalho que o `NextResponse.next({ request })` repassa à página (o que ela vai ler). */
const paraAPagina = (r: NextResponse, nome: string) => r.headers.get(`x-middleware-request-${nome}`)

function semRedirecionar(r: NextResponse) {
  expect(r.status).toBe(200)
  expect(r.headers.get('location')).toBeNull()
}

describe('áreas e leitura do exp', () => {
  test('áreas pela rota', () => {
    expect(areaDaRota('/app')).toBe('participante')
    expect(areaDaRota('/app/cupom')).toBe('participante')
    expect(areaDaRota('/admin')).toBe('equipe')
    expect(areaDaRota('/admin/moderacao/12')).toBe('equipe')
    expect(areaDaRota('/application')).toBeNull()
    expect(areaDaRota('/')).toBeNull()
  })

  test('segundos até vencer, sem verificar; token fora do formato → null', () => {
    expect(segundosAteVencer(jwt(AGORA_S + 300), AGORA)).toBe(300)
    expect(segundosAteVencer(jwt(AGORA_S - 10), AGORA)).toBe(-10)
    expect(segundosAteVencer('nao-e-jwt', AGORA)).toBeNull()
    expect(segundosAteVencer('a.bm9wZQ.c', AGORA)).toBeNull()
  })
})

describe('sem sessão', () => {
  test('GET /app → /entrar (307), com CSP de nonce e sem cache', async () => {
    const { deps, renovar } = dependencias()
    const r = await tratarBorda(pedido('/app/historico'), deps)
    expect(r.status).toBe(307)
    expect(r.headers.get('location')).toBe('http://localhost:3000/entrar')
    expect(r.headers.get('content-security-policy')).toContain(`'nonce-${NONCE}'`)
    expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect(renovar).not.toHaveBeenCalled()
  })

  test('GET /admin → /admin/entrar, com Referrer-Policy no-referrer e noindex', async () => {
    const r = await tratarBorda(pedido('/admin'), dependencias().deps)
    expect(r.headers.get('location')).toBe('http://localhost:3000/admin/entrar')
    expect(r.headers.get('referrer-policy')).toBe('no-referrer')
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  test.each(['/admin/entrar', '/admin/mfa', '/admin/convite'])('GET %s passa (entrada do painel)', async (rota) => {
    const r = await tratarBorda(pedido(rota), dependencias().deps)
    semRedirecionar(r)
    expect(r.headers.get('content-security-policy')).toContain(`'nonce-${NONCE}'`)
  })

  test('POST passa sempre (a Server Action responde nao_autenticado pelo serviço)', async () => {
    semRedirecionar(await tratarBorda(pedido('/app', { metodo: 'POST' }), dependencias().deps))
  })

  test('a sessão do participante não abre o painel (áreas separadas)', async () => {
    const r = await tratarBorda(
      pedido('/admin', { cookies: { baly_s: jwt(AGORA_S + 3600), baly_r: 'r' } }),
      dependencias().deps,
    )
    expect(r.headers.get('location')).toBe('http://localhost:3000/admin/entrar')
  })
})

describe('com sessão', () => {
  test('token longe de vencer: passa, sem renovar; nonce e CSP chegam à página', async () => {
    const { deps, renovar } = dependencias()
    const token = jwt(AGORA_S + LIMIAR_DE_RENOVACAO_S + 60)
    const r = await tratarBorda(pedido('/app', { cookies: { baly_s: token, baly_r: 'r', baly_ap: APARELHO } }), deps)
    semRedirecionar(r)
    expect(renovar).not.toHaveBeenCalled()
    expect(paraAPagina(r, 'x-nonce')).toBe(NONCE)
    expect(paraAPagina(r, 'content-security-policy')).toContain(`'nonce-${NONCE}'`)
    expect(r.cookies.getAll()).toEqual([])
  })

  test('a menos de 2 min de vencer: renova; cookies novos na resposta e já na requisição da página', async () => {
    const { deps, renovar } = dependencias()
    const r = await tratarBorda(
      pedido('/app', {
        cookies: { baly_s: jwt(AGORA_S + 30), baly_r: 'renova-velha', baly_ap: APARELHO },
        cabecalhos: { 'user-agent': 'navegador' },
      }),
      deps,
    )
    semRedirecionar(r)
    expect(renovar).toHaveBeenCalledWith('renova-velha', {
      ip: '127.0.0.1',
      user_agent: 'navegador',
      aparelho: APARELHO,
    })
    expect(r.cookies.get('baly_s')).toMatchObject({
      value: NOVA.access_token,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    })
    expect(r.cookies.get('baly_r')).toMatchObject({ value: 'renova-nova', httpOnly: true })
    expect(r.cookies.get('baly_m')).toMatchObject({ value: '1', httpOnly: false })
    expect(paraAPagina(r, 'cookie')).toContain(`baly_s=${NOVA.access_token}`)
    expect(paraAPagina(r, 'cookie')).not.toContain('renova-velha')
  })

  test('access token vencido ou ausente, com o refresh: renova também', async () => {
    const { deps, renovar } = dependencias()
    await tratarBorda(pedido('/app', { cookies: { baly_s: jwt(AGORA_S - 5), baly_r: 'r1' } }), deps)
    await tratarBorda(pedido('/app', { cookies: { baly_r: 'r2' } }), deps)
    expect(renovar.mock.calls.map((c) => c[0])).toEqual(['r1', 'r2'])
  })

  test('sessão revogada (sair, troca de senha) em GET: apaga os cookies e vai ao login', async () => {
    const { deps } = dependencias(() => Promise.resolve({ ok: false, erro: 'sessao_encerrada' }))
    const r = await tratarBorda(pedido('/app/perfil', { cookies: { baly_s: jwt(AGORA_S + 10), baly_r: 'r' } }), deps)
    expect(r.status).toBe(307)
    expect(r.headers.get('location')).toBe('http://localhost:3000/entrar')
    for (const nome of ['baly_s', 'baly_r', 'baly_m'])
      expect(r.cookies.get(nome)).toMatchObject({ value: '', maxAge: 0 })
  })

  test('sessão revogada em POST: passa sem redirecionar, já sem a sessão na requisição', async () => {
    const { deps } = dependencias(() => Promise.resolve({ ok: false, erro: 'sessao_encerrada' }))
    const r = await tratarBorda(
      pedido('/app', { metodo: 'POST', cookies: { baly_s: jwt(AGORA_S + 10), baly_r: 'r', baly_ap: APARELHO } }),
      deps,
    )
    semRedirecionar(r)
    expect(r.cookies.get('baly_s')).toMatchObject({ value: '', maxAge: 0 })
    expect(paraAPagina(r, 'cookie') ?? '').not.toContain('baly_s=')
  })

  test.each(['servico_pausado', 'tente_novamente', 'limite_excedido', 'erro_interno'] as const)(
    'falha passageira (%s): passa e não mexe nos cookies',
    async (erro) => {
      const { deps } = dependencias(() => Promise.resolve({ ok: false, erro }))
      const r = await tratarBorda(
        pedido('/app', { cookies: { baly_s: jwt(AGORA_S + 10), baly_r: 'r', baly_ap: APARELHO } }),
        deps,
      )
      semRedirecionar(r)
      expect(r.cookies.getAll()).toEqual([])
    },
  )

  test('renovação que lança (ambiente ausente): passageira também', async () => {
    const { deps } = dependencias(() => Promise.reject(new Error('EnvInvalidoError')))
    semRedirecionar(await tratarBorda(pedido('/app', { cookies: { baly_s: jwt(AGORA_S), baly_r: 'r' } }), deps))
  })

  test('equipe: renova com os cookies da equipe (SameSite=Strict, 8 h) e sem marcador', async () => {
    const { deps, renovar } = dependencias()
    const r = await tratarBorda(
      pedido('/admin/moderacao', { cookies: { baly_eq_s: jwt(AGORA_S + 5), baly_eq_r: 'r-eq', baly_ap: APARELHO } }),
      deps,
    )
    expect(renovar.mock.calls[0]?.[0]).toBe('r-eq')
    expect(r.cookies.get('baly_eq_s')).toMatchObject({ value: NOVA.access_token, sameSite: 'strict', maxAge: 8 * 3600 })
    expect(r.cookies.get('baly_m')).toBeUndefined()
  })
})

describe('na Vercel', () => {
  test('cookies __Host- e Secure; IP do x-real-ip (X-Forwarded-For ignorado)', async () => {
    const { deps, renovar } = dependencias(undefined, true)
    const r = await tratarBorda(
      pedido('/app', {
        cookies: { '__Host-baly_s': jwt(AGORA_S + 1), '__Host-baly_r': 'r', '__Host-baly_ap': APARELHO },
        cabecalhos: { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.99' },
      }),
      deps,
    )
    expect(renovar.mock.calls[0]?.[1].ip).toBe('203.0.113.7')
    expect(r.cookies.get('__Host-baly_s')).toMatchObject({ secure: true, httpOnly: true })
    expect(r.headers.get('content-security-policy')).toContain('upgrade-insecure-requests')
  })

  test('cookie sem o prefixo __Host- não vale como sessão na Vercel', async () => {
    const r = await tratarBorda(
      pedido('/app', { cookies: { baly_s: jwt(AGORA_S + 3600), baly_r: 'r' } }),
      dependencias(undefined, true).deps,
    )
    expect(r.status).toBe(307)
  })
})

describe('CSP e aparelho', () => {
  test("'wasm-unsafe-eval' só no cupom, no reenvio e no cupom aberto da moderação", async () => {
    const sessao = { baly_s: jwt(AGORA_S + 3600), baly_r: 'r', baly_eq_s: jwt(AGORA_S + 3600), baly_eq_r: 'r' }
    const csp = async (rota: string) =>
      (await tratarBorda(pedido(rota, { cookies: sessao }), dependencias().deps)).headers.get(
        'content-security-policy',
      ) ?? ''
    expect(await csp('/app/cupom')).toContain("'wasm-unsafe-eval'")
    expect(await csp('/app/cupom/reenviar/C-123')).toContain("'wasm-unsafe-eval'")
    expect(await csp('/admin/moderacao/45')).toContain("'wasm-unsafe-eval'")
    expect(await csp('/app')).not.toContain("'wasm-unsafe-eval'")
    expect(await csp('/admin/moderacao')).not.toContain("'wasm-unsafe-eval'")
    expect(await csp('/app')).toContain(SUPABASE)
  })

  test('S-23: a tela do cupom pede sessão; com ela, o Supabase no img-src (a foto de 60 s), sem wasm e sem cache', async () => {
    const rota = '/app/historico/cupom/C-12'
    const semSessao = await tratarBorda(pedido(rota), dependencias().deps)
    expect(semSessao.status).toBe(307)
    expect(semSessao.headers.get('location')).toBe('http://localhost:3000/entrar')

    const cookies = { baly_s: jwt(AGORA_S + 3600), baly_r: 'r', baly_ap: APARELHO }
    const r = await tratarBorda(pedido(rota, { cookies }), dependencias().deps)
    semRedirecionar(r)
    const csp = r.headers.get('content-security-policy') ?? ''
    const imgSrc = csp
      .split(';')
      .map((diretiva) => diretiva.trim())
      .find((diretiva) => diretiva.startsWith('img-src '))
    expect(imgSrc).toContain(SUPABASE)
    expect(csp).not.toContain("'wasm-unsafe-eval'")
    expect(r.headers.get('cache-control')).toBe('private, no-store')
  })

  test('sem cookie de aparelho válido, a borda cria um (HttpOnly, 180 dias) e já o passa à página', async () => {
    const r = await tratarBorda(
      pedido('/app', { cookies: { baly_s: jwt(AGORA_S + 3600), baly_r: 'r', baly_ap: 'forjado' } }),
      dependencias().deps,
    )
    expect(r.cookies.get('baly_ap')).toMatchObject({ value: NOVO_APARELHO, httpOnly: true, maxAge: 180 * 86_400 })
    expect(paraAPagina(r, 'cookie')).toContain(`baly_ap=${NOVO_APARELHO}`)
  })
})
