import { createServer, request } from 'node:http'
import type { IncomingHttpHeaders, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '../../../packages/core/src/config/env.ts'
import type { ConferenciaDoAlvo } from './alvo.ts'
import { criarTratador } from './aplicacao.ts'
import type { Executor, PedidoDeExecucao, ResultadoBruto } from './executor.ts'

const TOKEN = 'dG9rZW4tZGUtdGVzdGUtZG8tc2Vydmlkb3ItbG9jYWw'
const PUBLICO = join(import.meta.dirname, '..', 'publico')

// Valores fictícios, montados em tempo de execução para não deixar texto com cara de credencial no repositório.
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'YWJjZGVmZ2hpams'].join('.')
const SECRETA = ['sb', 'secret', 'VALOR-FICTICIO-DE-TESTE-0003'].join('_')

interface Resposta {
  readonly status: number
  readonly cabecalhos: IncomingHttpHeaders
  readonly corpo: string
}

interface Pedido {
  readonly metodo?: string
  readonly caminho?: string
  readonly cabecalhos?: Readonly<Record<string, string>>
  readonly corpo?: string
}

let servidor: Server
let porta = 0
let chamadas: PedidoDeExecucao[] = []
let terminar: (r: ResultadoBruto) => void = () => undefined
let alvo: ConferenciaDoAlvo = { ok: true, arquivo: 'C:\\fora\\dev.env' }

const executor: Executor = (pedido) => {
  chamadas.push(pedido)
  return new Promise((resolve) => {
    terminar = resolve
  })
}

function pedir(p: Pedido): Promise<Resposta> {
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
          resolve({
            status: res.statusCode ?? 0,
            cabecalhos: res.headers,
            corpo: Buffer.concat(partes).toString('utf8'),
          })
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
    'x-aceite-token': TOKEN,
    origin: `http://127.0.0.1:${String(porta)}`,
    'content-type': 'application/json',
    ...extra,
  }
  return Object.fromEntries(Object.entries(cabecalhos).filter(([nome]) => !sem.includes(nome)))
}

const executar = (corpo: unknown, cabecalhos: Record<string, string> = daApi()) =>
  pedir({ metodo: 'POST', caminho: '/api/executar', cabecalhos, corpo: JSON.stringify(corpo) })

beforeEach(async () => {
  chamadas = []
  alvo = { ok: true, arquivo: 'C:\\fora\\dev.env' }
  servidor = createServer()
  await new Promise<void>((resolve) => {
    servidor.listen(0, '127.0.0.1', resolve)
  })
  porta = (servidor.address() as AddressInfo).port
  servidor.on(
    'request',
    criarTratador({
      token: TOKEN,
      porta,
      pastaPublica: PUBLICO,
      executor,
      conferirAlvo: () => alvo,
      textos: { versao: 1 },
      ambienteBase: { PATH: 'C:\\Windows', SUPABASE_SECRET_KEY: 'sb_secret_do_terminal' },
    }),
  )
})

afterEach(async () => {
  terminar({ codigo: 0, saida: '{}', erro: '', ms: 1, tempoEsgotado: false })
  await new Promise<void>((resolve) => {
    servidor.close(() => {
      resolve()
    })
  })
})

describe('página e arquivos', () => {
  test('a página leva o token embutido e os cabeçalhos de segurança', async () => {
    const r = await pedir({})
    expect(r.status).toBe(200)
    expect(r.corpo).toContain(`content="${TOKEN}"`)
    expect(String(r.cabecalhos['content-security-policy'])).toContain("default-src 'self'")
    expect(r.cabecalhos['x-content-type-options']).toBe('nosniff')
    expect(r.cabecalhos['cache-control']).toBe('no-store')
  })

  test.each(['/../package.json', '/..%2f..%2fpackage.json', '/src/servidor.ts', '/index.html.bak', '/LEIA-ME.md'])(
    'só serve os arquivos da lista: %s → 404',
    async (caminho) => {
      expect((await pedir({ caminho })).status).toBe(404)
    },
  )

  test('método estranho é recusado', async () => {
    expect((await pedir({ metodo: 'PUT' })).status).toBe(405)
  })
})

describe('Host (DNS rebinding)', () => {
  test.each(['evil.com', `evil.com:4590`, 'localhost:1', `127.0.0.1.nip.io`])(
    'recusa Host %s, sem token',
    async (host) => {
      const r = await pedir({ cabecalhos: { host } })
      expect(r.status).toBe(403)
      expect(r.corpo).not.toContain(TOKEN)
    },
  )

  test('recusa Host errado também na API, mesmo com token', async () => {
    const r = await pedir({ caminho: '/api/estado', cabecalhos: { ...daApi(), host: 'evil.com' } })
    expect(r.status).toBe(403)
  })

  test('aceita localhost na porta certa', async () => {
    expect((await pedir({ cabecalhos: { host: `localhost:${String(porta)}` } })).status).toBe(200)
  })
})

describe('token e Origin nas rotas da API', () => {
  test('sem token é recusado (estado e execução)', async () => {
    expect((await pedir({ caminho: '/api/estado' })).status).toBe(403)
    expect((await executar({ id: 'roteiro-1' }, daApi({}, ['x-aceite-token']))).status).toBe(403)
    expect(chamadas).toHaveLength(0)
  })

  test('token errado é recusado', async () => {
    expect((await executar({ id: 'roteiro-1' }, daApi({ 'x-aceite-token': 'errado' }))).status).toBe(403)
    expect(chamadas).toHaveLength(0)
  })

  test.each([
    ['de outro site', daApi({ origin: 'http://evil.com' })],
    ['de outra porta', daApi({ origin: 'http://127.0.0.1:1' })],
    ['ausente', daApi({}, ['origin'])],
  ])('Origin %s é recusada', async (_rotulo, cabecalhos) => {
    expect((await executar({ id: 'roteiro-1' }, cabecalhos)).status).toBe(403)
    expect(chamadas).toHaveLength(0)
  })

  test('pedido marcado pelo navegador como de outro site é recusado', async () => {
    expect((await executar({ id: 'roteiro-1' }, daApi({ 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect(chamadas).toHaveLength(0)
  })

  test('corpo que não é JSON é recusado', async () => {
    const r = await pedir({
      metodo: 'POST',
      caminho: '/api/executar',
      cabecalhos: daApi({ 'content-type': 'text/plain' }),
      corpo: JSON.stringify({ id: 'roteiro-1' }),
    })
    expect(r.status).toBe(415)
    expect(chamadas).toHaveLength(0)
  })

  test('corpo grande demais é recusado', async () => {
    const r = await executar({ id: 'roteiro-1', lixo: 'x'.repeat(10_000) })
    expect(r.status).toBe(413)
    expect(chamadas).toHaveLength(0)
  })

  test('o estado diz o projeto-alvo (o ref do dev, que já é público)', async () => {
    const r = await pedir({ caminho: '/api/estado', cabecalhos: daApi() })
    expect(r.status).toBe(200)
    expect(r.cabecalhos['cache-control']).toBe('no-store')
    const estado = JSON.parse(r.corpo) as { projeto: string; alvo: { ok: boolean }; ocupado: unknown }
    expect(estado.projeto).toBe(REF_DESENVOLVIMENTO)
    expect(estado.alvo.ok).toBe(true)
    expect(JSON.stringify(estado)).not.toContain('dev.env')
  })
})

describe('lista branca e execução', () => {
  test.each([{ id: 'roteiro-9' }, { id: 'roteiro-1 --json' }, { id: '__proto__' }, { id: 'db push' }])(
    'identificador desconhecido é recusado: %o',
    async (corpo) => {
      const r = await executar(corpo)
      expect(r.status).toBe(400)
      expect(chamadas).toHaveLength(0)
    },
  )

  test('roda a CLI com os argumentos da tabela e o ambiente limpo, e devolve só JSON, código e duração', async () => {
    const r = await executar({ id: 'roteiro-1' })
    expect(r.status).toBe(202)
    const { execucao } = JSON.parse(r.corpo) as { execucao: string }
    expect(chamadas).toHaveLength(1)
    const [chamada] = chamadas
    expect(chamada?.args).toEqual(['roteiro', '1', '--json'])
    expect(chamada?.env.BALY_ENV_FILE).toBe('C:\\fora\\dev.env')
    expect(chamada?.env.BALY_CLI_FRENTE).toBe('aceite')
    expect(chamada?.env.SUPABASE_SECRET_KEY).toBeUndefined()

    const rodando = JSON.parse((await pedir({ caminho: `/api/execucao/${execucao}`, cabecalhos: daApi() })).corpo) as {
      estado: string
    }
    expect(rodando.estado).toBe('rodando')

    terminar({
      codigo: 0,
      saida: JSON.stringify({
        roteiro: 1,
        ok: true,
        evidencia: JWT,
      }),
      erro: `aviso com C:\\Users\\fulano\\Documents\\Baly\\.env.local e ${SECRETA}`,
      ms: 1234,
      tempoEsgotado: false,
    })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const fim = await pedir({ caminho: `/api/execucao/${execucao}`, cabecalhos: daApi() })
    expect(fim.cabecalhos['cache-control']).toBe('no-store')
    const corpo = JSON.parse(fim.corpo) as {
      estado: string
      resultado: { codigo_saida: number; ms: number; json: { roteiro: number }; erro: string }
    }
    expect(corpo.estado).toBe('terminou')
    expect(corpo.resultado.codigo_saida).toBe(0)
    expect(corpo.resultado.ms).toBe(1234)
    expect(corpo.resultado.json.roteiro).toBe(1)
    expect(fim.corpo).not.toContain('eyJ')
    expect(fim.corpo).not.toContain('sb_secret_')
    expect(fim.corpo).not.toContain('fulano')
    expect(fim.corpo).not.toContain('.env.local')
  })

  test('um comando por vez: o segundo pedido espera a vez (409)', async () => {
    expect((await executar({ id: 'roteiro-1' })).status).toBe(202)
    const segundo = await executar({ id: 'ataque-idor' })
    expect(segundo.status).toBe(409)
    expect(chamadas).toHaveLength(1)
  })

  test('fora do projeto de desenvolvimento, nada roda (412)', async () => {
    alvo = { ok: false, motivo: 'O arquivo de ambiente não aponta para o projeto de desenvolvimento.' }
    const r = await executar({ id: 'roteiro-1' })
    expect(r.status).toBe(412)
    expect(chamadas).toHaveLength(0)
  })

  test('execução inexistente ou mal formada → 404', async () => {
    expect((await pedir({ caminho: '/api/execucao/nao-e-uuid', cabecalhos: daApi() })).status).toBe(404)
    expect(
      (await pedir({ caminho: '/api/execucao/00000000-0000-4000-8000-000000000000', cabecalhos: daApi() })).status,
    ).toBe(404)
  })
})
