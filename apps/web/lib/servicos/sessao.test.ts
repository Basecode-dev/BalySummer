import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

/**
 * `gravarSessao`/`apagarSessao`/token do cadastro/aparelho sobre uma jarra de cookies dublada (o `cookies()` do Next
 * só existe dentro de uma requisição).
 */

interface Gravado {
  readonly valor: string
  readonly opcoes: Record<string, unknown>
}

const jarra = new Map<string, Gravado>()
let somenteLeitura = false

vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (nome: string) => {
        const c = jarra.get(nome)
        return c === undefined ? undefined : { name: nome, value: c.valor }
      },
      set: (nome: string, valor: string, opcoes: Record<string, unknown>) => {
        if (somenteLeitura) throw new Error('Cookies can only be modified in a Server Action or Route Handler.')
        jarra.set(nome, { valor, opcoes })
      },
    }),
  headers: () => Promise.resolve(new Headers({ 'user-agent': 'navegador' })),
}))

const { apagarSessao, garantirAparelho, gravarSessao, gravarTokenCadastro, lerToken, lerTokenCadastro } =
  await import('./sessao.ts')

const SESSAO = { access_token: 'acesso', refresh_token: 'renova', expira_em: 1 }

beforeEach(() => {
  jarra.clear()
  somenteLeitura = false
  vi.stubEnv('VERCEL', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('sessão em cookie HttpOnly', () => {
  test('participante: grava acesso, renovação e o marcador; a equipe não enxerga', async () => {
    await gravarSessao('participante', SESSAO)
    expect(jarra.get('baly_s')).toEqual({
      valor: 'acesso',
      opcoes: { httpOnly: true, secure: false, sameSite: 'lax', path: '/', maxAge: 30 * 86_400 },
    })
    expect(jarra.get('baly_r')?.valor).toBe('renova')
    expect(jarra.get('baly_m')).toMatchObject({ valor: '1', opcoes: { httpOnly: false } })
    expect(await lerToken('participante')).toBe('acesso')
    expect(await lerToken('equipe')).toBeNull()
  })

  test('sair de uma área não derruba a outra', async () => {
    await gravarSessao('participante', SESSAO)
    await gravarSessao('equipe', { ...SESSAO, access_token: 'acesso-eq' })
    await apagarSessao('participante')
    expect(await lerToken('participante')).toBeNull()
    expect(jarra.get('baly_s')).toMatchObject({ valor: '', opcoes: { maxAge: 0 } })
    expect(await lerToken('equipe')).toBe('acesso-eq')
  })

  test('na Vercel, __Host- e Secure', async () => {
    vi.stubEnv('VERCEL', '1')
    await gravarSessao('equipe', SESSAO)
    expect(jarra.get('__Host-baly_eq_s')).toMatchObject({ opcoes: { secure: true, sameSite: 'strict' } })
  })
})

describe('token do cadastro e aparelho', () => {
  test('token do cadastro: grava até o expira_em e lê de volta', async () => {
    await gravarTokenCadastro('selado', new Date(Date.now() + 600_000).toISOString())
    expect(await lerTokenCadastro()).toBe('selado')
    expect(jarra.get('baly_cad')?.opcoes.httpOnly).toBe(true)
  })

  test('aparelho: cria um UUID se faltar e reaproveita depois', async () => {
    const primeiro = await garantirAparelho()
    expect(primeiro).toMatch(/^[0-9a-f-]{36}$/)
    expect(await garantirAparelho()).toBe(primeiro)
  })

  test('aparelho fora de Server Action (cookies só de leitura): null, sem lançar', async () => {
    somenteLeitura = true
    expect(await garantirAparelho()).toBeNull()
  })
})
