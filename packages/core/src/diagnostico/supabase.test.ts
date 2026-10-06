import { describe, expect, test } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import type { Buscar } from './supabase.ts'
import { verificarChavePublicavel, verificarChaveSecreta, verificarProjeto } from './supabase.ts'

const env = envDeTeste()

function respondendo(status: number, corpo: unknown = {}): Buscar {
  return () => Promise.resolve(Response.json(corpo, { status }))
}

const semRede: Buscar = () => Promise.reject(new TypeError('fetch failed'))

const projetoSaudavel = {
  region: 'sa-east-1',
  status: 'ACTIVE_HEALTHY',
  database: { postgres_engine: '17', version: '17.6.1.155' },
}

describe('verificarChavePublicavel', () => {
  test('ok quando a API aceita a chave, enviada no cabeçalho apikey', async () => {
    const chamadas: { url: string; apikey: string | null }[] = []
    const buscar: Buscar = (entrada, init) => {
      const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
      chamadas.push({ url, apikey: new Headers(init?.headers).get('apikey') })
      return Promise.resolve(Response.json({}))
    }
    expect((await verificarChavePublicavel(env, buscar)).estado).toBe('ok')
    expect(chamadas).toEqual([{ url: `${env.SUPABASE_URL}/auth/v1/settings`, apikey: env.SUPABASE_PUBLISHABLE_KEY }])
  })

  test('falha com o status quando a chave é recusada', async () => {
    expect(await verificarChavePublicavel(env, respondendo(401))).toMatchObject({
      estado: 'falha',
      detalhe: 'recusada (HTTP 401)',
    })
  })

  test('falha sem estourar quando não há rede', async () => {
    expect(await verificarChavePublicavel(env, semRede)).toMatchObject({
      estado: 'falha',
      detalhe: 'sem resposta (rede ou tempo esgotado)',
    })
  })
})

describe('verificarChaveSecreta', () => {
  test('ok quando o Auth aceita a chave', async () => {
    expect((await verificarChaveSecreta(env, () => Promise.resolve(null))).estado).toBe('ok')
  })

  test('falha quando o Auth recusa ou a chamada estoura', async () => {
    expect(await verificarChaveSecreta(env, () => Promise.resolve(403))).toMatchObject({
      estado: 'falha',
      detalhe: 'recusada (HTTP 403)',
    })
    expect((await verificarChaveSecreta(env, () => Promise.reject(new Error('rede')))).estado).toBe('falha')
  })
})

describe('verificarProjeto', () => {
  const estados = async (buscar: Buscar) =>
    Object.fromEntries((await verificarProjeto(env, buscar)).map((v) => [v.id, v.estado]))

  test('ok para projeto ativo, em São Paulo, com Postgres 17', async () => {
    expect(await estados(respondendo(200, projetoSaudavel))).toEqual({
      'supabase-token': 'ok',
      'supabase-estado': 'ok',
      'supabase-regiao': 'ok',
      'supabase-postgres': 'ok',
    })
  })

  test('falha na região, no estado e na versão quando o projeto foge do combinado', async () => {
    const fora = { region: 'us-east-1', status: 'INACTIVE', database: { version: '15.8.1.100' } }
    expect(await estados(respondendo(200, fora))).toEqual({
      'supabase-token': 'ok',
      'supabase-estado': 'falha',
      'supabase-regiao': 'falha',
      'supabase-postgres': 'falha',
    })
  })

  test('falha só no token quando ele é recusado, a resposta é estranha ou não há rede', async () => {
    expect(await estados(respondendo(401))).toEqual({ 'supabase-token': 'falha' })
    expect(await estados(respondendo(200, { inesperado: true }))).toEqual({ 'supabase-token': 'falha' })
    expect(await estados(semRede)).toEqual({ 'supabase-token': 'falha' })
  })
})
