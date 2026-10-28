import { createServer, request } from 'node:http'
import type { IncomingHttpHeaders, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { RespostaDaAcao } from './acoes.ts'
import { CORPO_MAXIMO, criarTratador, lerPedido } from './http.ts'
import type { Executor } from './http.ts'

const TOKEN = 'dG9rZW4tZGUtdGVzdGUtZG8tYXBwLXByb3Zpc29yaW8'
const PUBLICO = join(import.meta.dirname, 'publico')

// Valores fictícios, montados em tempo de execução para não deixar texto com cara de credencial no repositório.
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'YWJjZGVmZ2hpams'].join('.')
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9)

interface Resposta {
  readonly status: number
  readonly cabecalhos: IncomingHttpHeaders
  readonly corpo: Buffer
}

let servidor: Server
let porta = 0
let chamadas: { nome: string; persona: string | null; dados: unknown }[] = []
let respostaDaAcao: RespostaDaAcao = { ok: true, dados: { saldo: 4 }, passos: [] }
let respostaDaFoto: Awaited<ReturnType<Executor['foto']>> = { ok: true, bytes: JPEG }

const executor: Executor = {
  acoes: new Set(['cliente.resumo', 'auditor.fila']),
  acao: (nome, persona, dados) => {
    chamadas.push({ nome, persona, dados })
    return Promise.resolve(respostaDaAcao)
  },
  foto: (persona, dados) => {
    chamadas.push({ nome: 'foto', persona, dados })
    return Promise.resolve(respostaDaFoto)
  },
}

function pedir(p: {
  metodo?: string
  caminho?: string
  cabecalhos?: Readonly<Record<string, string>>
  corpo?: string
}): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: porta,
        method: p.metodo ?? 'GET',
        path: p.caminho ?? '/',
        headers: { host: `127.0.0.1:${String(porta)}`, ...p.cabecalhos },
      },
      (res) => {
        const partes: Buffer[] = []
        res.on('data', (parte: Buffer) => partes.push(parte))
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, cabecalhos: res.headers, corpo: Buffer.concat(partes) })
        })
      },
    )
    req.on('error', reject)
    req.end(p.corpo)
  })
}

/** Cabeçalhos de um pedido da própria página; `sem` tira os nomeados (para provar que cada um é exigido). */
function daApi(extra: Readonly<Record<string, string>> = {}, sem: readonly string[] = []): Record<string, string> {
  const cabecalhos: Record<string, string> = {
    'x-app-token': TOKEN,
    origin: `http://127.0.0.1:${String(porta)}`,
    'content-type': 'application/json',
    ...extra,
  }
  return Object.fromEntries(Object.entries(cabecalhos).filter(([nome]) => !sem.includes(nome)))
}

const acao = (corpo: unknown, cabecalhos: Record<string, string> = daApi(), caminho = '/api/acao') =>
  pedir({ metodo: 'POST', caminho, cabecalhos, corpo: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) })

const json = (r: Resposta): Record<string, unknown> => JSON.parse(r.corpo.toString('utf8')) as Record<string, unknown>

beforeEach(async () => {
  chamadas = []
  respostaDaAcao = { ok: true, dados: { saldo: 4 }, passos: [] }
  respostaDaFoto = { ok: true, bytes: JPEG }
  servidor = createServer()
  await new Promise<void>((resolve) => {
    servidor.listen(0, '127.0.0.1', resolve)
  })
  porta = (servidor.address() as AddressInfo).port
  servidor.on('request', criarTratador({ token: TOKEN, porta, pastaPublica: PUBLICO, executor }))
})

afterEach(async () => {
  await new Promise<void>((resolve) => {
    servidor.close(() => {
      resolve()
    })
  })
})

describe('página e arquivos', () => {
  test('a página leva o token embutido e os cabeçalhos de segurança (CSP sem inline; img só self e blob:)', async () => {
    const r = await pedir({})
    expect(r.status).toBe(200)
    expect(r.corpo.toString('utf8')).toContain(`content="${TOKEN}"`)
    expect(r.cabecalhos['content-security-policy']).toContain("script-src 'self'")
    expect(r.cabecalhos['content-security-policy']).toContain("img-src 'self' blob:")
    expect(r.cabecalhos['content-security-policy']).not.toContain('unsafe-inline')
    expect(r.cabecalhos['cache-control']).toBe('no-store')
    expect(r.cabecalhos['x-frame-options']).toBe('DENY')
  })

  test('só os arquivos da lista: nada de caminho vindo do navegador', async () => {
    expect((await pedir({ caminho: '/app.js' })).status).toBe(200)
    expect((await pedir({ caminho: '/estilo.css' })).status).toBe(200)
    for (const caminho of ['/../servidor.ts', '/publico/app.js', '/index.html', '/%2e%2e/http.ts']) {
      expect((await pedir({ caminho })).status).toBe(404)
    }
  })

  test('Host diferente de 127.0.0.1/localhost com a porta é recusado antes de tudo (DNS rebinding)', async () => {
    for (const host of ['evil.test', `evil.test:${String(porta)}`, '127.0.0.1', `127.0.0.1:${String(porta + 1)}`]) {
      const r = await pedir({ cabecalhos: { host } })
      expect(r.status).toBe(403)
      expect(r.corpo.toString('utf8')).not.toContain(TOKEN)
    }
    expect((await pedir({ cabecalhos: { host: `localhost:${String(porta)}` } })).status).toBe(200)
  })
})

describe('API', () => {
  test('ação da lista, com token e origem: chama o executor e devolve o JSON', async () => {
    const r = await acao({ acao: 'cliente.resumo', persona: 'cliente-0a1b2c3d', dados: { x: 1 } })
    expect(r.status).toBe(200)
    expect(json(r)).toEqual({ ok: true, dados: { saldo: 4 }, passos: [] })
    expect(chamadas).toEqual([{ nome: 'cliente.resumo', persona: 'cliente-0a1b2c3d', dados: { x: 1 } }])
  })

  test('sem token, token errado, origem estranha ou de outro site: 403 e o executor não é chamado', async () => {
    const corpo = { acao: 'cliente.resumo' }
    expect((await acao(corpo, daApi({}, ['x-app-token']))).status).toBe(403)
    expect((await acao(corpo, daApi({ 'x-app-token': `${TOKEN}x` }))).status).toBe(403)
    expect((await acao(corpo, daApi({}, ['origin']))).status).toBe(403)
    expect((await acao(corpo, daApi({ origin: 'http://evil.test' }))).status).toBe(403)
    expect((await acao(corpo, daApi({ 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect(chamadas).toEqual([])
  })

  test('só POST com JSON de até 16 KB', async () => {
    expect((await pedir({ caminho: '/api/acao', cabecalhos: daApi() })).status).toBe(405)
    expect((await acao({ acao: 'cliente.resumo' }, daApi({ 'content-type': 'text/plain' }))).status).toBe(415)
    const grande = JSON.stringify({ acao: 'cliente.resumo', dados: { x: 'a'.repeat(CORPO_MAXIMO) } })
    expect((await acao(grande)).status).toBe(413)
    expect((await acao('{nao é json')).status).toBe(400)
    expect(chamadas).toEqual([])
  })

  test('ação fora da lista, persona com cara de caminho ou dados que não são objeto: 400', async () => {
    expect(json(await acao({ acao: 'cliente.apagarTudo' }))).toMatchObject({ erro: 'acao_desconhecida' })
    expect(json(await acao({ acao: 'process.exit' }))).toMatchObject({ erro: 'acao_invalida' })
    expect(json(await acao({ acao: 'cliente.resumo', persona: '../segredos' }))).toMatchObject({
      erro: 'persona_invalida',
    })
    expect(json(await acao({ acao: 'cliente.resumo', dados: [1, 2] }))).toMatchObject({ erro: 'dados_invalidos' })
    expect(chamadas).toEqual([])
  })

  test('a resposta passa pela última barreira: sessão, token do cadastro e JWT nunca chegam ao navegador', async () => {
    respostaDaAcao = {
      ok: true,
      dados: { primeiro_nome: 'Ana', sessao: { access_token: JWT }, token_cadastro: 'abc', nota: `token ${JWT}` },
      passos: [],
    }
    const r = await acao({ acao: 'cliente.resumo', persona: 'cliente-0a1b2c3d' })
    const texto = r.corpo.toString('utf8')
    expect(texto).not.toContain('eyJ')
    expect(texto).not.toContain('token_cadastro')
    expect(json(r)).toEqual({ ok: true, dados: { primeiro_nome: 'Ana', nota: 'token [removido]' }, passos: [] })
  })
})

describe('foto do cupom', () => {
  const pedirFoto = (corpo: unknown) => acao(corpo, daApi(), '/api/foto')

  test('devolve os bytes JPEG da foto (a URL assinada fica no servidor)', async () => {
    const r = await pedirFoto({ acao: 'auditor.foto', persona: 'auditor-0a1b2c3d', dados: { id: 7, foto_id: 'f' } })
    expect(r.status).toBe(200)
    expect(r.cabecalhos['content-type']).toBe('image/jpeg')
    expect(new Uint8Array(r.corpo)).toEqual(JPEG)
    expect(chamadas).toEqual([{ nome: 'foto', persona: 'auditor-0a1b2c3d', dados: { id: 7, foto_id: 'f' } }])
  })

  test('na falha do serviço, o JSON do erro; e a rota só aceita a ação auditor.foto', async () => {
    respostaDaFoto = { ok: false, resposta: { ok: false, erro: 'foto_nao_vista', mensagem: 'x', passos: [] } }
    const falha = await pedirFoto({ acao: 'auditor.foto', persona: 'auditor-0a1b2c3d', dados: {} })
    expect(json(falha)).toMatchObject({ ok: false, erro: 'foto_nao_vista' })
    expect(json(await pedirFoto({ acao: 'cliente.resumo', dados: {} }))).toMatchObject({ erro: 'acao_desconhecida' })
  })
})

describe('lerPedido', () => {
  test('persona e dados são opcionais (nulo e objeto vazio)', () => {
    expect(lerPedido('{"acao":"app.estado"}')).toEqual({ ok: true, acao: 'app.estado', persona: null, dados: {} })
  })

  test('nome da ação só no formato app.x, cliente.x ou auditor.x', () => {
    for (const acao of ['cliente', 'cliente.', 'cliente.a', 'outro.acao', 'cliente.x-y', 'Cliente.resumo']) {
      expect(lerPedido(JSON.stringify({ acao }))).toEqual({ ok: false, erro: 'acao_invalida' })
    }
  })
})
