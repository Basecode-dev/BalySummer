import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { envDeTeste } from '../config/env.fixture.ts'
import { carregarEnvApi } from '../config/env.ts'
import { criarIpConfiavel } from './adaptador.ts'
import { criarSinais } from '../cripto/sinais.ts'
import { dependenciasPadrao, hashesDoContextoPadrao } from './dependencias.ts'
import { ok } from './erros.ts'
import { servicoPublico } from './servico.ts'

const env = carregarEnvApi(envDeTeste())
const CTX = { ip: criarIpConfiavel('198.51.100.60'), user_agent: 'teste/1.0', aparelho: null }

describe('dependenciasPadrao: o que ainda não existe ou não está configurado falha fechado', () => {
  test('papel pelo papel_srv (P-025; regras em papel.test.ts): pedido sem papel recusa sem tocar no banco', async () => {
    const deps = dependenciasPadrao(env, { fonte: {} })
    expect(await deps.conferirPapel({} as never, [])).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('sem SIGNALS_HMAC_KEY, limite e registro de acesso recusam sem tocar no banco (P-028)', async () => {
    const deps = dependenciasPadrao(env, { fonte: {} })
    expect(await deps.consumirLimite([{ uso: 'x', valor: 'y', maximo: 1, janela_s: 1 }])).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(await deps.registrarAcesso({} as never, CTX, 'rota')).toBe(false)
  })

  test('cripto e sinais prontos para os serviços; os sinais só exigem a chave quando usados', () => {
    const chave = Buffer.alloc(32, 5).toString('base64')
    const deps = dependenciasPadrao(env, { fonte: { SIGNALS_HMAC_KEY: chave } })
    expect(deps.cripto?.().hmacCpf('12345678909')).toMatch(/^[0-9a-f]{64}$/)
    expect(deps.sinais?.().chave('login', 'x')).toMatch(/^login:[0-9a-f]{64}$/)
    const semChave = dependenciasPadrao(env, { fonte: {} })
    expect(() => semChave.sinais?.()).toThrow('SIGNALS_HMAC_KEY')
  })

  test('hashesDoContextoPadrao (cupom url da frente U): a mesma chave e derivação do registro de acesso', () => {
    const chave = Buffer.alloc(32, 5).toString('base64')
    const hashes = hashesDoContextoPadrao({ SIGNALS_HMAC_KEY: chave })
    expect(hashes.ip(CTX.ip)).toBe(criarSinais(chave).hash('ip', CTX.ip))
    expect(hashes.aparelho('a1')).toBe(criarSinais(chave).hash('aparelho', 'a1'))
    expect(() => hashesDoContextoPadrao({}).ip(CTX.ip)).toThrow('SIGNALS_HMAC_KEY')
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
