import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { envDeTeste } from '../config/env.fixture.ts'
import { carregarEnvApi } from '../config/env.ts'
import { criarIpConfiavel } from './adaptador.ts'
import { dependenciasPadrao } from './dependencias.ts'
import { ok } from './erros.ts'
import { servicoPublico } from './servico.ts'

const env = carregarEnvApi(envDeTeste())
const CTX = { ip: criarIpConfiavel('198.51.100.60'), user_agent: 'teste/1.0', aparelho: null }

describe('dependenciasPadrao: o que ainda não existe falha fechado', () => {
  test('papel, limite e registro de acesso recusam até a função SQL da frente B existir', async () => {
    const deps = dependenciasPadrao(env, { fonte: {} })
    expect(await deps.conferirPapel({} as never, ['gestao'])).toEqual({ ok: false, erro: 'erro_interno' })
    expect(await deps.consumirLimite([{ uso: 'x', valor: 'y', maximo: 1, janela_s: 1 }])).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(await deps.registrarAcesso({} as never, CTX, 'rota')).toBe(false)
  })

  test('sem TURNSTILE_SECRET_KEY, só o serviço com Turnstile falha (erro_interno, sem chamar a Cloudflare)', async () => {
    const registros: unknown[] = []
    const deps = dependenciasPadrao(env, { fonte: {}, falhou: (r) => registros.push(r) })
    const comCaptcha = servicoPublico({
      nome: 'teste.captcha',
      entrada: z.strictObject({}),
      turnstile: 'entrar',
      executar: () => Promise.resolve(ok(1)),
    })
    const semCaptcha = servicoPublico({
      nome: 'teste.sem_captcha',
      entrada: z.strictObject({}),
      executar: () => Promise.resolve(ok(1)),
    })
    expect(await comCaptcha(deps, { entrada: { turnstile: 't' }, ctx: CTX })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(registros).toEqual([{ servico: 'teste.captcha', etapa: 'turnstile', detalhe: 'EnvInvalidoError' }])
    expect(await semCaptcha(deps, { entrada: {}, ctx: CTX })).toEqual({ ok: true, dados: 1 })
  })
})
