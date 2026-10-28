import { tmpdir } from 'node:os'
import { describe, expect, test } from 'vitest'
import { ambienteDoFilho, criarExecutor } from './executor.ts'

describe('ambiente da CLI filha', () => {
  test('tira segredos e ajustes herdados do terminal; a CLI lê tudo só do arquivo de ambiente', () => {
    const env = ambienteDoFilho(
      {
        PATH: 'C:\\Windows',
        SystemRoot: 'C:\\Windows',
        SUPABASE_SECRET_KEY: 'sb_secret_do_terminal',
        SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
        SUPABASE_ACCESS_TOKEN: 'sbp_do_terminal',
        APP_ENCRYPTION_KEY: 'v1:x',
        CPF_HMAC_PEPPER: 'x',
        SIGNALS_HMAC_KEY: 'x',
        TURNSTILE_SECRET_KEY: 'x',
        BALY_MODO: 'local',
        BALY_DEPURAR: '1',
        BALY_ENV_FILE: 'C:\\outro.env',
        BALY_CLI_FRENTE: 'outra',
        NODE_OPTIONS: '--require C:\\malicioso.js',
      },
      { BALY_ENV_FILE: 'C:\\dev.env', BALY_CLI_FRENTE: 'aceite' },
    )
    expect(env).toEqual({
      PATH: 'C:\\Windows',
      SystemRoot: 'C:\\Windows',
      BALY_ENV_FILE: 'C:\\dev.env',
      BALY_CLI_FRENTE: 'aceite',
    })
  })
})

describe('executor (spawn sem shell, com tempo limite)', () => {
  const node = (codigo: string) => criarExecutor({ programa: process.execPath, prefixo: ['-e', codigo], cwd: tmpdir() })

  test('devolve a saída, o código de saída e a duração', async () => {
    const r = await node('process.stdout.write(JSON.stringify({ok:true,args:process.argv.slice(1)}))')({
      args: ['roteiro', '1', '--json'],
      env: {},
      tempoLimiteMs: 20_000,
    })
    expect(r.codigo).toBe(0)
    expect(r.tempoEsgotado).toBe(false)
    expect(JSON.parse(r.saida)).toEqual({ ok: true, args: ['roteiro', '1', '--json'] })
    expect(r.ms).toBeGreaterThanOrEqual(0)
  })

  test('os argumentos chegam literais, sem shell no meio', async () => {
    const perigoso = '& echo injetado > NUL ; $(whoami) `id`'
    const r = await node('process.stdout.write(JSON.stringify(process.argv.slice(1)))')({
      args: [perigoso],
      env: {},
      tempoLimiteMs: 20_000,
    })
    expect(JSON.parse(r.saida)).toEqual([perigoso])
  })

  test('a entrada padrão fecha vazia (a CLI não fica esperando senha)', async () => {
    const r = await node(
      'let n=0;process.stdin.on("data",d=>{n+=d.length}).on("end",()=>process.stdout.write(String(n)))',
    )({
      args: [],
      env: {},
      tempoLimiteMs: 20_000,
    })
    expect(r.saida).toBe('0')
  })

  test('encerra o processo que passa do tempo limite', async () => {
    const inicio = Date.now()
    const r = await node('setTimeout(() => {}, 60000)')({ args: [], env: {}, tempoLimiteMs: 500 })
    expect(r.tempoEsgotado).toBe(true)
    expect(r.codigo).not.toBe(0)
    expect(Date.now() - inicio).toBeLessThan(15_000)
  })
})
