import { afterEach, describe, expect, test, vi } from 'vitest'
import { dublesDoCupom, excecaoSql, okSql, TOKEN } from '../cupom/dubles.fixture.ts'
import type { RespostaDublada } from '../cupom/dubles.fixture.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { falha } from '../nucleo/erros.ts'
import type { Contexto } from '../nucleo/servico.ts'
import {
  criarConsultarCep,
  FUNCAO_DA_SESSAO,
  LIMITE_DO_CORPO_CEP,
  TEMPO_LIMITE_CEP_MS,
  VALIDADE_DO_CACHE_CEP_MS,
} from './cep.ts'
import { UFS } from './esquemas.ts'

/**
 * `endereco cep` (S-05, S05-06 e S05-V1 a V3; CONTRATO-TELAS P3): ViaCEP com host fixo, sem rede nos testes (o
 * `fetch` é dublado), atrás do `servico()` (sessão e limite).
 */

const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.77'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-x' }
const URL_ESPERADA = 'https://viacep.com.br/ws/01001000/json/'

/** Forma da resposta do ViaCEP para um CEP público (Praça da Sé); só os 4 campos do contrato saem. */
const PRACA_DA_SE = {
  cep: '01001-000',
  logradouro: 'Praça da Sé',
  complemento: 'lado ímpar',
  unidade: '',
  bairro: 'Sé',
  localidade: 'São Paulo',
  uf: 'SP',
  estado: 'São Paulo',
  regiao: 'Sudeste',
  ibge: '3550308',
  gia: '1004',
  ddd: '11',
  siafi: '7107',
}
const ESPERADO = { logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' }

const JSON_UTF8 = { 'content-type': 'application/json; charset=utf-8' }
const respostaJson = (corpo: unknown, init: ResponseInit = {}) =>
  new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status: 200, headers: JSON_UTF8, ...init })

/** Corpo em pedaços, sem `content-length` (como uma resposta em *chunked*). */
function respostaEmPedacos(texto: string): Response {
  const bytes = new TextEncoder().encode(texto)
  const corpo = new ReadableStream<Uint8Array>({
    start(controle) {
      for (let i = 0; i < bytes.length; i += 1024) controle.enqueue(bytes.slice(i, i + 1024))
      controle.close()
    },
  })
  return new Response(corpo, { status: 200, headers: JSON_UTF8 })
}

/** O que a `account_summary` responde (só a sessão importa ao CEP). */
const SESSAO_VALIDA = okSql({ nome: '[teste] CEP', saldo: 0, nao_lidas: 0, em_analise: 0 })

function montar(
  resposta: () => Promise<Response> = () => Promise.resolve(respostaJson(PRACA_DA_SE)),
  extras = {},
  sessaoNoBanco: RespostaDublada = SESSAO_VALIDA,
) {
  const fetch = vi.fn<typeof globalThis.fetch>(resposta)
  let agora = 1_000_000
  const consultar = criarConsultarCep({ fetch, agora: () => agora, ...extras })
  const dubles = dublesDoCupom({ [FUNCAO_DA_SESSAO]: sessaoNoBanco })
  const chamar = (entrada: unknown, token: string | null = TOKEN) =>
    consultar(dubles.deps, { entrada, token, ctx: CTX })
  const avancar = (ms: number) => {
    agora += ms
  }
  return { fetch, chamar, avancar, ...dubles }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('consultarCep (endereco cep, ViaCEP)', () => {
  test('S05-06: CEP com ou sem hífen → logradouro, bairro, cidade e UF (só os 4 campos do contrato)', async () => {
    for (const cep of ['01001000', '01001-000', ' 01001-000 ']) {
      const { chamar, fetch } = montar()
      expect(await chamar({ cep })).toEqual({ ok: true, dados: ESPERADO })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  test('S05-V1: URL fixa só com os 8 dígitos, redirect: error, sinal de timeout de 3 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const { chamar, fetch } = montar()
    await chamar({ cep: '01001-000' })
    const [entrada, init] = fetch.mock.calls[0] ?? []
    expect(typeof entrada).toBe('string')
    const url = typeof entrada === 'string' ? entrada : ''
    expect(url).toBe(URL_ESPERADA)
    expect(new URL(url).host).toBe('viacep.com.br')
    expect(init?.redirect).toBe('error')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(TEMPO_LIMITE_CEP_MS).toBe(3000)
    expect(timeout).toHaveBeenCalledWith(3000)
  })

  test('S05-V1: corpo acima de 8 KB → cep_indisponivel (com ou sem content-length); abaixo, passa', async () => {
    expect(LIMITE_DO_CORPO_CEP).toBe(8192)
    const grande = JSON.stringify(PRACA_DA_SE) + ' '.repeat(LIMITE_DO_CORPO_CEP)
    for (const resposta of [() => respostaJson(grande), () => respostaEmPedacos(grande)]) {
      const { chamar } = montar(() => Promise.resolve(resposta()))
      expect(await chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'cep_indisponivel' })
    }
    const pequeno = JSON.stringify(PRACA_DA_SE) + ' '.repeat(100)
    const { chamar } = montar(() => Promise.resolve(respostaEmPedacos(pequeno)))
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: true, dados: ESPERADO })
    // `content-length` declarado acima do limite (ou ilegível): recusado sem ler o corpo.
    for (const declarado of ['999999', 'abc']) {
      const corpo = respostaJson(pequeno, { headers: { ...JSON_UTF8, 'content-length': declarado } })
      if (corpo.body === null) throw new Error('corpo')
      const ler = vi.spyOn(corpo.body, 'getReader')
      const m = montar(() => Promise.resolve(corpo))
      expect(await m.chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'cep_indisponivel' })
      expect(ler).not.toHaveBeenCalled()
    }
  })

  test('rede, timeout, redirecionamento e HTTP fora de 200 → cep_indisponivel', async () => {
    const falhas: (() => Promise<Response>)[] = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
      () => Promise.reject(new TypeError('unexpected redirect')),
      () => Promise.resolve(respostaJson(PRACA_DA_SE, { status: 500 })),
      () => Promise.resolve(respostaJson({ erro: true }, { status: 400 })),
      () => Promise.resolve(respostaJson(PRACA_DA_SE, { status: 429 })),
      () => Promise.resolve(new Response(null, { status: 301, headers: { location: 'https://exemplo.test/' } })),
    ]
    for (const resposta of falhas) {
      const { chamar } = montar(resposta)
      expect(await chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'cep_indisponivel' })
    }
  })

  test('S05-V2: HTML, tipo errado, campo inesperado, UF inexistente ou CEP diferente → cep_indisponivel', async () => {
    const muitosCampos = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`campo${String(i)}`, 'x']))
    const casos: Response[] = [
      new Response('<html><body>Bloqueado</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
      respostaJson('<html><body>Bloqueado</body></html>'),
      new Response(JSON.stringify(PRACA_DA_SE), { status: 200, headers: { 'content-type': 'text/plain' } }),
      new Response(JSON.stringify(PRACA_DA_SE), { status: 200 }),
      respostaJson({ ...PRACA_DA_SE, logradouro: 123 }),
      respostaJson({ ...PRACA_DA_SE, extra: { a: 1 } }),
      respostaJson({ ...PRACA_DA_SE, ...muitosCampos }),
      respostaJson({ ...PRACA_DA_SE, bairro: 'x'.repeat(121) }),
      respostaJson({ ...PRACA_DA_SE, uf: 'XX' }),
      respostaJson({ ...PRACA_DA_SE, uf: 'sp' }),
      respostaJson({ ...PRACA_DA_SE, cep: '01001-001' }),
      respostaJson({ ...PRACA_DA_SE, cep: undefined }),
      respostaJson({ ...PRACA_DA_SE, localidade: '' }),
      respostaJson({ ...PRACA_DA_SE, localidade: undefined }),
      respostaJson([PRACA_DA_SE]),
      respostaJson('null'),
      respostaJson('{"cep": "01001-000", '),
      respostaJson({ erro: false }),
    ]
    for (const resposta of casos) {
      const { chamar } = montar(() => Promise.resolve(resposta))
      expect(await chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'cep_indisponivel' })
    }
  })

  test('S05-V2: erro: true e "true" → cep_nao_encontrado', async () => {
    for (const corpo of [{ erro: true }, { erro: 'true' }]) {
      const { chamar } = montar(() => Promise.resolve(respostaJson(corpo)))
      expect(await chamar({ cep: '99999999' })).toEqual({ ok: false, erro: 'cep_nao_encontrado' })
    }
  })

  test('CEP geral da cidade (sem logradouro nem bairro) → campos vazios, a tela libera a digitação', async () => {
    const corpo = { ...PRACA_DA_SE, cep: '13010-000', logradouro: '', bairro: '', localidade: 'Campinas' }
    const { chamar } = montar(() => Promise.resolve(respostaJson(corpo)))
    expect(await chamar({ cep: '13010000' })).toEqual({
      ok: true,
      dados: { logradouro: '', bairro: '', cidade: 'Campinas', uf: 'SP' },
    })
  })

  test('S05-V3: CEP com letras, 7 ou 9 dígitos, ../ ou campo a mais → entrada_invalida, sem sessão nem rede', async () => {
    // Código de campo do contrato (§1.3): `campos.cep: cep_invalido`, "CEP inválido: são 8 números."
    for (const cep of [
      '0100100a',
      '0100100',
      '010010000',
      '../01001000',
      '01001000/../',
      '01001 000',
      '',
      '٠١٠٠١٠٠٠',
      '0'.repeat(13),
      1001000,
    ]) {
      const { chamar, fetch, ordem } = montar()
      expect(await chamar({ cep })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { cep: 'cep_invalido' },
      })
      expect(fetch).not.toHaveBeenCalled()
      expect(ordem).toEqual([])
    }
    for (const entrada of [{ cep: '01001000', url: 'https://exemplo.test/' }, {}, null, '01001000']) {
      const { chamar, fetch, ordem } = montar()
      expect(await chamar(entrada)).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(fetch).not.toHaveBeenCalled()
      expect(ordem).toEqual([])
    }
  })

  test('exige sessão: sem token → nao_autenticado, sem rede', async () => {
    const { chamar, fetch } = montar()
    expect(await chamar({ cep: '01001000' }, null)).toEqual({ ok: false, erro: 'nao_autenticado' })
    expect(fetch).not.toHaveBeenCalled()
  })

  test('sessão conferida no banco: token de quem já saiu → sessao_encerrada, sem rede nem cache', async () => {
    expect(FUNCAO_DA_SESSAO).toBe('account_summary')
    const saiu = excecaoSql('not_authenticated', '28000')
    const { chamar, fetch, rpc, usuario, sessao } = montar(undefined, {}, saiu)
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(fetch).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith('account_summary', { p_user_id: usuario, p_session_id: sessao })

    // Com o CEP já no cache (de quando a sessão valia), a sessão encerrada continua recusada.
    let valida = true
    const comCache = montar(undefined, {}, () => (valida ? SESSAO_VALIDA : saiu))
    expect(await comCache.chamar({ cep: '01001000' })).toEqual({ ok: true, dados: ESPERADO })
    valida = false
    expect(await comCache.chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(comCache.fetch).toHaveBeenCalledTimes(1)
  })

  test('limite pelo servico(): 30 por hora por participante e por faixa de IP; estourado → sem rede', async () => {
    const { chamar, fetch, deps, usuario, ordem } = montar()
    await chamar({ cep: '01001000' })
    expect(ordem).toEqual(['sessao', 'limite', 'sql:account_summary'])
    expect(deps.consumirLimite).toHaveBeenCalledWith([
      { uso: 'endereco_cep', valor: usuario, maximo: 30, janela_s: 3600 },
      { uso: 'endereco_cep_ip', valor: '198.51.100.0/24', maximo: 60, janela_s: 60 },
    ])
    expect(fetch).toHaveBeenCalledTimes(1)

    deps.consumirLimite.mockResolvedValueOnce(falha('limite_excedido', { aguarde_s: 120 }))
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 120 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('cache curto por CEP: acerto sem rede (o limite conta igual); vencido, busca de novo', async () => {
    expect(VALIDADE_DO_CACHE_CEP_MS).toBeGreaterThan(0)
    expect(VALIDADE_DO_CACHE_CEP_MS).toBeLessThanOrEqual(15 * 60_000)
    const { chamar, fetch, avancar, deps } = montar()
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: true, dados: ESPERADO })
    expect(await chamar({ cep: '01001-000' })).toEqual({ ok: true, dados: ESPERADO })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(deps.consumirLimite).toHaveBeenCalledTimes(2)
    avancar(VALIDADE_DO_CACHE_CEP_MS + 1)
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: true, dados: ESPERADO })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  test('cache: "não encontrado" fica guardado; indisponível não', async () => {
    const naoAchou = montar(() => Promise.resolve(respostaJson({ erro: true })))
    await naoAchou.chamar({ cep: '99999999' })
    expect(await naoAchou.chamar({ cep: '99999999' })).toEqual({ ok: false, erro: 'cep_nao_encontrado' })
    expect(naoAchou.fetch).toHaveBeenCalledTimes(1)

    const foraDoAr = montar(() => Promise.resolve(respostaJson(PRACA_DA_SE, { status: 503 })))
    await foraDoAr.chamar({ cep: '01001000' })
    await foraDoAr.chamar({ cep: '01001000' })
    expect(foraDoAr.fetch).toHaveBeenCalledTimes(2)
  })

  test('cache com tamanho máximo: o mais antigo sai primeiro', async () => {
    const respostas: Record<string, unknown> = {
      '01001000': PRACA_DA_SE,
      '13010000': { ...PRACA_DA_SE, cep: '13010-000', localidade: 'Campinas' },
      '20010000': { ...PRACA_DA_SE, cep: '20010-000', localidade: 'Rio de Janeiro', uf: 'RJ' },
    }
    const { chamar, fetch } = montar(() => Promise.resolve(respostaJson({})), { max_entradas: 2 })
    fetch.mockImplementation((url) => {
      const cep = /\/ws\/(\d{8})\/json\/$/.exec(typeof url === 'string' ? url : '')?.[1] ?? ''
      return Promise.resolve(respostaJson(respostas[cep]))
    })
    for (const cep of ['01001000', '13010000', '20010000']) await chamar({ cep })
    expect(fetch).toHaveBeenCalledTimes(3)
    await chamar({ cep: '20010000' })
    await chamar({ cep: '13010000' })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(await chamar({ cep: '01001000' })).toEqual({ ok: true, dados: ESPERADO })
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  test('o CEP nunca vai para o registro de falha (nem junto do usuário)', async () => {
    const falhas: (() => Promise<Response>)[] = [
      () => Promise.reject(new TypeError('fetch failed for https://viacep.com.br/ws/01001000/json/')),
      () => Promise.resolve(respostaJson(PRACA_DA_SE, { status: 500 })),
      () => Promise.resolve(respostaJson({ ...PRACA_DA_SE, cep: '01001-001' })),
      () => Promise.resolve(respostaJson('<html>01001000</html>')),
    ]
    for (const resposta of falhas) {
      const { chamar, deps, usuario } = montar(resposta)
      await chamar({ cep: '01001-000' })
      const registros = JSON.stringify(deps.falhou.mock.calls)
      expect(deps.falhou).toHaveBeenCalled()
      expect(registros).not.toContain('01001')
      expect(registros).not.toContain('viacep.com.br/ws')
      expect(registros).not.toContain(usuario)
    }
  })

  test('as 27 UFs', () => {
    expect(new Set(UFS).size).toBe(27)
    expect(UFS).toContain('DF')
  })
})
