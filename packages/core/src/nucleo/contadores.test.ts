import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { criarIpConfiavel } from './adaptador.ts'
import {
  criarConsumidorDeLimite,
  criarHashesDoContexto,
  criarRegistroDeAcesso,
  segundosAteVirar,
} from './contadores.ts'
import type { Contexto } from './servico.ts'
import { criarVerificadorDeSessao } from './sessao.ts'

const cripto = criarCripto(envDeTeste())
const sinais = criarSinais(Buffer.alloc(32, 5).toString('base64'))
const semChave = () => {
  throw new Error('sem SIGNALS_HMAC_KEY')
}
const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.77'), user_agent: 'teste/1.0', aparelho: 'aparelho-123' }
const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const claims = {
  iss: EMISSOR,
  sub: randomUUID(),
  session_id: randomUUID(),
  role: 'authenticated',
  aal: 'aal1',
  amr: [],
}
const verificada = await criarVerificadorDeSessao(
  { getClaims: () => Promise.resolve({ data: { claims }, error: null }) },
  { emissor: EMISSOR },
)('token-de-teste')
if (!verificada.ok) throw new Error('sessão de teste inválida')
const SESSAO = verificada.dados

function sqlQueResponde(...respostas: RespostaSql[]) {
  const fila = [...respostas]
  return {
    rpc: vi.fn<(funcao: string, args: Readonly<Record<string, unknown>>) => Promise<RespostaSql>>(() =>
      Promise.resolve(fila.shift() ?? { data: null, error: null }),
    ),
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('consumirLimite: rate_hit_srv com a chave em HMAC (P-028)', () => {
  test('dentro do limite: uma chamada por contador, chave `uso:<hmac>`, janela em segundos; o valor nunca vai cru', async () => {
    const sql = sqlQueResponde({ data: true, error: null }, { data: true, error: null })
    const consumir = criarConsumidorDeLimite(sql, () => sinais)
    const r = await consumir([
      { uso: 'cadastro_ip', valor: '198.51.100.0/24', maximo: 30, janela_s: 60 },
      { uso: 'envio_email_hora', valor: 'ana@teste.local', maximo: 3, janela_s: 3600 },
    ])
    expect(r).toEqual({ ok: true, dados: null })
    expect(sql.rpc).toHaveBeenNthCalledWith(1, 'rate_hit_srv', {
      p_chave: sinais.chave('cadastro_ip', '198.51.100.0/24'),
      p_limite: 30,
      p_janela: '60 seconds',
    })
    expect(JSON.stringify(sql.rpc.mock.calls)).not.toContain('ana@teste.local')
  })

  test('algum contador estourado → limite_excedido, com os segundos até a janela virar', async () => {
    vi.useFakeTimers()
    // 2000-01-01 00:00 -03:00 é a origem das janelas no banco; 20 s depois de uma virada de minuto, faltam 40 s.
    vi.setSystemTime(new Date('2026-10-25T15:00:20-03:00'))
    const sql = sqlQueResponde({ data: true, error: null }, { data: false, error: null })
    const r = await criarConsumidorDeLimite(
      sql,
      () => sinais,
    )([
      { uso: 'a', valor: '1', maximo: 5, janela_s: 3600 },
      { uso: 'b', valor: '2', maximo: 1, janela_s: 60 },
    ])
    expect(r).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 40 })
  })

  test('falha fechado: erro do banco, resposta estranha ou sem a chave dos sinais → erro_interno', async () => {
    const pedido = [{ uso: 'x', valor: 'y', maximo: 1, janela_s: 60 }]
    const comErro = sqlQueResponde({ data: null, error: { code: '22023', message: 'invalid_key' } })
    expect(await criarConsumidorDeLimite(comErro, () => sinais)(pedido)).toEqual({ ok: false, erro: 'erro_interno' })
    const estranha = sqlQueResponde({ data: 'sim', error: null })
    expect(await criarConsumidorDeLimite(estranha, () => sinais)(pedido)).toEqual({ ok: false, erro: 'erro_interno' })
    const sql = sqlQueResponde()
    expect(await criarConsumidorDeLimite(sql, semChave)(pedido)).toEqual({ ok: false, erro: 'erro_interno' })
    expect(sql.rpc).not.toHaveBeenCalled()
  })

  test('P-154: falha passageira do banco no contador → tente_novamente ou servico_pausado, registrada com o SQLSTATE', async () => {
    const pedido = [{ uso: 'x', valor: 'y', maximo: 1, janela_s: 60 }]
    const registros: string[] = []
    const registrar = (detalhe: string) => {
      registros.push(detalhe)
    }
    const pool = sqlQueResponde({ data: null, error: { code: 'PGRST003', message: 'Timed out acquiring connection' } })
    expect(await criarConsumidorDeLimite(pool, () => sinais, registrar)(pedido)).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
    const rede = sqlQueResponde({ data: null, error: { code: '', message: 'TypeError: fetch failed', status: 0 } })
    expect(await criarConsumidorDeLimite(rede, () => sinais, registrar)(pedido)).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
    // Código do mapa vindo do contador não vaza (seria defeito nosso): continua erro_interno, também registrado.
    const mapeado = sqlQueResponde({ data: null, error: { code: '22023', message: 'invalid_input' } })
    expect(await criarConsumidorDeLimite(mapeado, () => sinais, registrar)(pedido)).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(registros).toEqual([
      'rate_hit_srv: sqlstate PGRST003',
      'rate_hit_srv: sqlstate ? http 0',
      'rate_hit_srv: sqlstate 22023 invalid_input',
    ])
  })

  test('pedido mal formado (uso, máximo ou janela) → erro_interno, sem chamar o banco', async () => {
    const sql = sqlQueResponde()
    const consumir = criarConsumidorDeLimite(sql, () => sinais)
    for (const pedido of [
      { uso: 'Com Espaco', valor: 'y', maximo: 1, janela_s: 60 },
      { uso: 'x', valor: 'y', maximo: 0, janela_s: 60 },
      { uso: 'x', valor: 'y', maximo: 1, janela_s: 86_401 },
      { uso: 'x', valor: 'y', maximo: 1.5, janela_s: 60 },
    ]) {
      expect(await consumir([pedido])).toEqual({ ok: false, erro: 'erro_interno' })
    }
    expect(sql.rpc).not.toHaveBeenCalled()
  })
})

describe('segundosAteVirar: janelas alinhadas à meia-noite de São Paulo, como no banco', () => {
  test('a janela diária vira às 03:00 UTC', () => {
    expect(segundosAteVirar(86_400, Date.parse('2026-10-25T02:59:00Z'))).toBe(60)
    expect(segundosAteVirar(86_400, Date.parse('2026-10-25T03:00:00Z'))).toBe(86_400)
    expect(segundosAteVirar(3600, Date.parse('2026-10-25T12:59:30Z'))).toBe(30)
  })
})

describe('registrarAcesso: log_access_srv com IP cifrado e hashes (Marco Civil, P-028)', () => {
  test('grava com a sessão verificada; IP só cifrado (AAD da linha) e em HMAC; aparelho e user-agent em HMAC', async () => {
    const sql = sqlQueResponde({ data: { ok: true, novo: true }, error: null })
    const registrar = criarRegistroDeAcesso(
      sql,
      () => cripto,
      () => sinais,
    )
    expect(await registrar(SESSAO, CTX, 'conta.entrar')).toBe(true)

    const [funcao, args] = sql.rpc.mock.calls[0] ?? []
    expect(funcao).toBe('log_access_srv')
    const { p_ip_enc, ...resto } = args as Record<string, unknown>
    expect(resto).toEqual({
      p_user_id: SESSAO.user_id,
      p_session_id: SESSAO.session_id,
      p_ip_hash: sinais.hash('ip', CTX.ip),
      p_rota: 'conta.entrar',
      p_ua_hash: sinais.hash('user_agent', 'teste/1.0'),
      p_device_hash: sinais.hash('aparelho', 'aparelho-123'),
    })
    expect(typeof p_ip_enc).toBe('string')
    expect(String(p_ip_enc)).not.toContain('198.51.100.77')
    expect(cripto.decifrar(String(p_ip_enc), `access_logs.ip_enc:${SESSAO.user_id}`)).toBe('198.51.100.77')
    expect(() => cripto.decifrar(String(p_ip_enc), `access_logs.ip_enc:${randomUUID()}`)).toThrow()
  })

  test('sem aparelho: p_device_hash nulo (o banco não grava aparelho)', async () => {
    const sql = sqlQueResponde({ data: { ok: true, novo: false }, error: null })
    await criarRegistroDeAcesso(
      sql,
      () => cripto,
      () => sinais,
    )(SESSAO, { ...CTX, aparelho: null }, 'conta.entrar')
    expect(sql.rpc.mock.calls[0]?.[1]).toMatchObject({ p_device_hash: null })
  })

  test('P-148: sessão que o banco não reconhece (not_authenticated) → sessao_encerrada, não uma falha qualquer', async () => {
    const encerrada = sqlQueResponde({ data: null, error: { code: '28000', message: 'not_authenticated' } })
    expect(
      await criarRegistroDeAcesso(
        encerrada,
        () => cripto,
        () => sinais,
      )(SESSAO, CTX, 'cupom.url'),
    ).toBe('sessao_encerrada')
  })

  test('qualquer outra falha (banco, resposta sem ok, chave ausente) devolve falso: a ação é recusada', async () => {
    const erro = sqlQueResponde({ data: null, error: { code: '22023', message: 'invalid_input' } })
    expect(
      await criarRegistroDeAcesso(
        erro,
        () => cripto,
        () => sinais,
      )(SESSAO, CTX, 'conta.entrar'),
    ).toBe(false)
    const rede = sqlQueResponde({ data: null, error: { code: '', message: 'TypeError: fetch failed' } })
    expect(
      await criarRegistroDeAcesso(
        rede,
        () => cripto,
        () => sinais,
      )(SESSAO, CTX, 'conta.entrar'),
    ).toBe(false)
    const semOk = sqlQueResponde({ data: { novo: true }, error: null })
    expect(
      await criarRegistroDeAcesso(
        semOk,
        () => cripto,
        () => sinais,
      )(SESSAO, CTX, 'conta.entrar'),
    ).toBe(false)
    const sql = sqlQueResponde()
    expect(await criarRegistroDeAcesso(sql, () => cripto, semChave)(SESSAO, CTX, 'conta.entrar')).toBe(false)
    expect(sql.rpc).not.toHaveBeenCalled()
  })
})

describe('HashesDoContexto: os mesmos hashes em todo o sistema (pedido da frente U para o cupom url)', () => {
  test('ip, aparelho e user-agent com os usos fixos de SIGNALS_HMAC_KEY', () => {
    const hashes = criarHashesDoContexto(() => sinais)
    expect(hashes.ip(CTX.ip)).toBe(sinais.hash('ip', '198.51.100.77'))
    expect(hashes.aparelho('aparelho-123')).toBe(sinais.hash('aparelho', 'aparelho-123'))
    expect(hashes.userAgent('teste/1.0')).toBe(sinais.hash('user_agent', 'teste/1.0'))
  })

  test('são exatamente os que o registro de acesso grava (mesma chave e derivação)', async () => {
    const sql = sqlQueResponde({ data: { ok: true, novo: true }, error: null })
    await criarRegistroDeAcesso(
      sql,
      () => cripto,
      () => sinais,
    )(SESSAO, CTX, 'cupom.url')
    const hashes = criarHashesDoContexto(() => sinais)
    expect(sql.rpc.mock.calls[0]?.[1]).toMatchObject({
      p_ip_hash: hashes.ip(CTX.ip),
      p_device_hash: hashes.aparelho('aparelho-123'),
      p_ua_hash: hashes.userAgent('teste/1.0'),
    })
  })

  test('sem a chave, lança (o servico() transforma em erro_interno): nunca um hash sem segredo', () => {
    expect(() => criarHashesDoContexto(semChave).ip(CTX.ip)).toThrow()
  })
})
