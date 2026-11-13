import { describe, expect, test, vi } from 'vitest'
import { REF_DESENVOLVIMENTO } from '../config/env.ts'
import { criarIpConfiavel } from './adaptador.ts'
import { ACOES_TURNSTILE, criarVerificadorTurnstile, URL_SITEVERIFY } from './turnstile.ts'
import type { ConfigTurnstile } from './turnstile.ts'

const SEGREDO_REAL = ['0x4', 'A'.repeat(7), 'SEGREDO-DE-TESTE-DO-SERVICO'].join('')
const SEGREDO_TESTE = '1x0000000000000000000000000000000AA'
const PRODUCAO = { modo: 'ligado', ref: 'abcdefghij0123456789' } as const
const IP = criarIpConfiavel('198.51.100.40')
const TOKEN = 'token-do-widget.0123456789'

function siteverify(resposta: unknown, status = 200) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(resposta), { status, headers: { 'content-type': 'application/json' } }),
    ),
  )
}

function verificador(buscar: typeof fetch, extra: Partial<ConfigTurnstile> = {}) {
  return criarVerificadorTurnstile({ segredo: () => SEGREDO_REAL, ambiente: PRODUCAO, fetch: buscar, ...extra })
}

const APROVADO = { success: true, 'error-codes': [], action: 'entrar', hostname: 'vaidebaly.com.br' }

describe('Turnstile validado no servidor (siteverify)', () => {
  test('as 10 ações do contrato, com os nomes do guia do front (R2: endereço; S-10: baixar os dados; S-11: perfil)', () => {
    expect([...ACOES_TURNSTILE]).toEqual([
      'cadastro',
      'reenviar_codigo',
      'entrar',
      'recuperar',
      'admin_entrar',
      'cupom_url',
      'resgate',
      'endereco',
      'lgpd_baixar',
      'perfil',
    ])
  })

  test('aprova o token certo e envia secret, response e remoteip do IpConfiavel', async () => {
    const buscar = siteverify(APROVADO)
    expect(await verificador(buscar)({ token: TOKEN, acao: 'entrar', ip: IP })).toEqual({ ok: true, dados: null })
    const [url, init] = buscar.mock.calls[0] ?? []
    expect(url).toBe(URL_SITEVERIFY)
    expect(init?.method).toBe('POST')
    expect(init?.redirect).toBe('error')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '')).toEqual({
      secret: SEGREDO_REAL,
      response: TOKEN,
      remoteip: '198.51.100.40',
    })
  })

  test.each([
    ['ausente', undefined],
    ['vazio', ''],
    ['que não é texto', 12345],
    ['maior que 2048 caracteres', 'x'.repeat(2049)],
  ])('token %s → captcha_invalido, sem chamar a Cloudflare', async (_caso, token) => {
    const buscar = siteverify(APROVADO)
    expect(await verificador(buscar)({ token, acao: 'entrar', ip: IP })).toEqual({
      ok: false,
      erro: 'captcha_invalido',
    })
    expect(buscar).not.toHaveBeenCalled()
  })

  test.each([['invalid-input-response'], ['timeout-or-duplicate'], ['missing-input-response']])(
    'recusa da Cloudflare (%s) → captcha_invalido',
    async (codigo) => {
      const buscar = siteverify({ success: false, 'error-codes': [codigo] })
      expect(await verificador(buscar)({ token: TOKEN, acao: 'entrar', ip: IP })).toEqual({
        ok: false,
        erro: 'captcha_invalido',
      })
    },
  )

  test('token emitido para outra ação (entrar usado no resgate) → captcha_invalido', async () => {
    const buscar = siteverify(APROVADO)
    expect(await verificador(buscar)({ token: TOKEN, acao: 'resgate', ip: IP })).toEqual({
      ok: false,
      erro: 'captcha_invalido',
    })
  })

  test('com hostnames configurados, token de outro site → captcha_invalido', async () => {
    const buscar = siteverify({ ...APROVADO, hostname: 'site-falso.example' })
    const verificar = verificador(buscar, { hostnames: ['vaidebaly.com.br'] })
    expect(await verificar({ token: TOKEN, acao: 'entrar', ip: IP })).toEqual({ ok: false, erro: 'captcha_invalido' })
  })

  test('Cloudflare fora do ar, lenta ou com resposta estranha → servico_pausado', async () => {
    const semRede = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')))
    const pedido = { token: TOKEN, acao: 'entrar', ip: IP } as const
    expect(await verificador(semRede)(pedido)).toEqual({ ok: false, erro: 'servico_pausado' })
    expect(await verificador(siteverify({}, 503))(pedido)).toEqual({ ok: false, erro: 'servico_pausado' })
    expect(await verificador(siteverify({ success: false, 'error-codes': ['internal-error'] }))(pedido)).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
    expect(await verificador(siteverify('isto não é o formato'))(pedido)).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
  })

  test('segredo recusado pela Cloudflare é erro nosso → erro_interno', async () => {
    const buscar = siteverify({ success: false, 'error-codes': ['invalid-input-secret'] })
    expect(await verificador(buscar)({ token: TOKEN, acao: 'entrar', ip: IP })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })
})

describe('chaves de teste da Cloudflare', () => {
  test('fora do desenvolvimento são recusadas sem chamar a Cloudflare → erro_interno', async () => {
    const buscar = siteverify({ success: true, action: '' })
    const verificar = verificador(buscar, { segredo: () => SEGREDO_TESTE, ambiente: PRODUCAO })
    expect(await verificar({ token: TOKEN, acao: 'entrar', ip: IP })).toEqual({ ok: false, erro: 'erro_interno' })
    expect(buscar).not.toHaveBeenCalled()
  })

  test('no BalySummer e na pilha local são aceitas, mesmo sem ação no token de teste', async () => {
    for (const ambiente of [
      { modo: 'ligado', ref: REF_DESENVOLVIMENTO },
      { modo: 'local', ref: null },
    ] as const) {
      const verificar = verificador(siteverify({ success: true, action: '' }), {
        segredo: () => SEGREDO_TESTE,
        ambiente,
      })
      expect(await verificar({ token: 'XXXX.DUMMY.TOKEN.XXXX', acao: 'cadastro', ip: IP })).toEqual({
        ok: true,
        dados: null,
      })
    }
  })

  test('mesmo no dev, ação diferente da esperada é recusada', async () => {
    const ambiente = { modo: 'ligado', ref: REF_DESENVOLVIMENTO } as const
    const verificar = verificador(siteverify({ success: true, action: 'entrar' }), {
      segredo: () => SEGREDO_TESTE,
      ambiente,
    })
    expect(await verificar({ token: TOKEN, acao: 'resgate', ip: IP })).toEqual({ ok: false, erro: 'captcha_invalido' })
  })
})
