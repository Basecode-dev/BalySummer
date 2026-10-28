/**
 * O tratador HTTP do front de aceite (provisório, só no dev). Toda requisição passa por:
 *
 * 1. **Host** igual a `127.0.0.1:<porta>` ou `localhost:<porta>` (contra DNS rebinding), senão 403;
 * 2. arquivos só de uma lista fixa (sem caminho vindo do navegador); a página leva o token desta execução;
 * 3. na API: token no cabeçalho `X-Aceite-Token` (em tempo constante); no POST, também `Origin` da própria página,
 *    `Sec-Fetch-Site` (quando o navegador manda) e corpo JSON de até 2 KB;
 * 4. `POST /api/executar {id, parametros?}`: lista branca (`comandos.ts`) → trava do dev (`alvo.ts`) → um comando por
 *    vez → a CLI roda em segundo plano; o navegador acompanha por `GET /api/execucao/<id>`;
 * 5. ao navegador volta só o JSON da CLI (limpo de novo), o código de saída, a duração e a saída de erro filtrada.
 *
 * Testes: `aplicacao.test.ts`.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { REF_DESENVOLVIMENTO } from '../../../packages/core/src/config/env.ts'
import type { ConferenciaDoAlvo } from './alvo.ts'
import { montarChamada } from './comandos.ts'
import { ambienteDoFilho } from './executor.ts'
import type { Executor, ResultadoBruto } from './executor.ts'
import {
  CABECALHOS_DE_SEGURANCA,
  filtrarSaidaDeErro,
  hostPermitido,
  limparJson,
  origemPermitida,
  tokenConfere,
} from './seguranca.ts'

export interface OpcoesDaAplicacao {
  /** Gerado a cada início do servidor; vai embutido na página e volta no cabeçalho `X-Aceite-Token`. */
  readonly token: string
  readonly porta: number
  readonly pastaPublica: string
  readonly executor: Executor
  /** Trava do dev, conferida antes de cada comando (e mostrada no estado). */
  readonly conferirAlvo: () => ConferenciaDoAlvo
  /** As explicações de cada página, servidas em `/textos.json`. */
  readonly textos: unknown
  /** O ambiente de quem subiu o servidor; a CLI filha herda só o que não é sensível (`ambienteDoFilho`). */
  readonly ambienteBase?: Readonly<Record<string, string | undefined>>
}

/** A página (com o token) e os arquivos que ela usa. Nada fora desta lista é servido. */
const ARQUIVOS: ReadonlyMap<string, { readonly arquivo: string; readonly tipo: string }> = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
])

const MARCA_DO_TOKEN = '__TOKEN_DO_ACEITE__'
const CORPO_MAXIMO = 2048
const EXECUCOES_GUARDADAS = 40
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

interface Resposta {
  readonly status: number
  readonly corpo: string
  readonly tipo: string
}

const comoJson = (status: number, corpo: unknown): Resposta => ({
  status,
  corpo: JSON.stringify(corpo),
  tipo: 'application/json; charset=utf-8',
})

const recusa = (status: number, erro: string, mensagem?: string): Resposta =>
  comoJson(status, mensagem === undefined ? { erro } : { erro, mensagem })

interface ResultadoParaONavegador {
  readonly codigo_saida: number | null
  readonly ms: number
  readonly tempo_esgotado: boolean
  /** O JSON que a CLI imprimiu (`--json`), limpo de novo; nulo se não houve JSON. */
  readonly json: unknown
  /** A saída de erro, filtrada e curta. */
  readonly erro: string
}

interface Execucao {
  readonly id: string
  readonly comando: string
  readonly equivalente: string
  readonly inicio: number
  estado: 'rodando' | 'terminou'
  resultado: ResultadoParaONavegador | null
}

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto.trim()) as unknown
  } catch {
    return null
  }
}

function paraONavegador(bruto: ResultadoBruto, literais: readonly string[]): ResultadoParaONavegador {
  return {
    codigo_saida: bruto.codigo,
    ms: bruto.ms,
    tempo_esgotado: bruto.tempoEsgotado,
    json: limparJson(lerJson(bruto.saida), literais),
    erro: filtrarSaidaDeErro(bruto.erro, literais),
  }
}

/** Lê o corpo até `CORPO_MAXIMO`; acima disso, devolve nulo (e descarta o resto). */
function lerCorpo(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    const partes: Buffer[] = []
    let tamanho = 0
    req.on('data', (parte: Buffer) => {
      tamanho += parte.length
      if (tamanho <= CORPO_MAXIMO) partes.push(parte)
    })
    req.on('end', () => {
      resolve(tamanho > CORPO_MAXIMO ? null : Buffer.concat(partes).toString('utf8'))
    })
    req.on('error', () => {
      resolve(null)
    })
  })
}

const FALHA_AO_CHAMAR: ResultadoBruto = {
  codigo: null,
  saida: '',
  erro: 'falha ao chamar a CLI',
  ms: 0,
  tempoEsgotado: false,
}

export function criarTratador(opcoes: OpcoesDaAplicacao): (req: IncomingMessage, res: ServerResponse) => void {
  const execucoes = new Map<string, Execucao>()
  /** A execução mais recente de cada comando (para a página reencontrar o resultado depois de navegar). */
  const ultimas = new Map<string, string>()
  let ocupado: Execucao | null = null

  function guardar(execucao: Execucao): void {
    execucoes.set(execucao.id, execucao)
    ultimas.set(execucao.comando, execucao.id)
    for (const [id, antiga] of execucoes) {
      if (execucoes.size <= EXECUCOES_GUARDADAS) break
      if (antiga.estado === 'terminou') execucoes.delete(id)
    }
  }

  const vista = (e: Execucao) => ({
    execucao: e.id,
    comando: e.comando,
    equivalente: e.equivalente,
    estado: e.estado,
    iniciada_em: new Date(e.inicio).toISOString(),
    decorrido_ms: e.resultado?.ms ?? Date.now() - e.inicio,
    resultado: e.resultado,
  })

  function estado(): Resposta {
    const alvo = opcoes.conferirAlvo()
    return comoJson(200, {
      projeto: REF_DESENVOLVIMENTO,
      alvo: alvo.ok ? { ok: true } : { ok: false, motivo: alvo.motivo },
      ocupado: ocupado === null ? null : vista(ocupado),
      ultimas: Object.fromEntries([...ultimas].filter(([, id]) => execucoes.has(id))),
    })
  }

  async function executar(req: IncomingMessage): Promise<Resposta> {
    if (!origemPermitida(req.headers.origin, opcoes.porta)) return recusa(403, 'origem_recusada')
    const site = req.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin') return recusa(403, 'origem_recusada')
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return recusa(415, 'tipo_invalido')
    const corpo = await lerCorpo(req)
    if (corpo === null) return recusa(413, 'corpo_grande_demais')

    const montagem = montarChamada(lerJson(corpo))
    if (!montagem.ok) return recusa(400, montagem.erro)
    if (ocupado !== null) {
      return recusa(409, 'ocupado', `Já há um comando rodando (${ocupado.comando}). Espere ele terminar.`)
    }
    const alvo = opcoes.conferirAlvo()
    if (!alvo.ok) return recusa(412, 'alvo_recusado', alvo.motivo)

    const execucao: Execucao = {
      id: randomUUID(),
      comando: montagem.id,
      equivalente: montagem.equivalente,
      inicio: Date.now(),
      estado: 'rodando',
      resultado: null,
    }
    ocupado = execucao
    guardar(execucao)
    const env = ambienteDoFilho(opcoes.ambienteBase ?? process.env, { ...montagem.env, BALY_ENV_FILE: alvo.arquivo })
    const literais = [alvo.arquivo, alvo.arquivo.replaceAll('\\', '/')]
    const terminar = (bruto: ResultadoBruto) => {
      execucao.resultado = paraONavegador(bruto, literais)
      execucao.estado = 'terminou'
      if (ocupado === execucao) ocupado = null
    }
    opcoes.executor({ args: montagem.args, env, tempoLimiteMs: montagem.tempoLimiteMs }).then(terminar, () => {
      terminar(FALHA_AO_CHAMAR)
    })
    return comoJson(202, { execucao: execucao.id, equivalente: execucao.equivalente })
  }

  function arquivo(caminho: string): Resposta {
    const entrada = ARQUIVOS.get(caminho)
    if (entrada === undefined) return recusa(404, 'nao_encontrado')
    let conteudo: string
    try {
      conteudo = readFileSync(join(opcoes.pastaPublica, entrada.arquivo), 'utf8')
    } catch {
      return recusa(404, 'nao_encontrado')
    }
    if (caminho === '/') conteudo = conteudo.split(MARCA_DO_TOKEN).join(opcoes.token)
    return { status: 200, corpo: conteudo, tipo: entrada.tipo }
  }

  async function tratar(req: IncomingMessage): Promise<Resposta> {
    // 1. Host: antes de qualquer outra coisa (inclusive da página, que leva o token).
    if (!hostPermitido(req.headers.host, opcoes.porta)) {
      return { status: 403, corpo: 'Host recusado.', tipo: 'text/plain; charset=utf-8' }
    }
    const caminho = (req.url ?? '/').split('?')[0] ?? '/'
    const metodo = req.method ?? 'GET'

    if (!caminho.startsWith('/api/')) {
      if (metodo !== 'GET' && metodo !== 'HEAD') return recusa(405, 'metodo_nao_permitido')
      if (caminho === '/textos.json') return comoJson(200, opcoes.textos)
      return arquivo(caminho)
    }

    // 2. API: o token desta execução do servidor, e nenhuma Origin estranha.
    if (!tokenConfere(req.headers['x-aceite-token'], opcoes.token)) return recusa(403, 'token_recusado')
    const origem = req.headers.origin
    if (origem !== undefined && !origemPermitida(origem, opcoes.porta)) return recusa(403, 'origem_recusada')

    if (caminho === '/api/estado' && metodo === 'GET') return estado()
    if (caminho === '/api/executar' && metodo === 'POST') return executar(req)
    const id = /^\/api\/execucao\/([^/]+)$/.exec(caminho)?.[1]
    if (id !== undefined && metodo === 'GET') {
      const execucao = UUID.test(id) ? execucoes.get(id) : undefined
      return execucao === undefined ? recusa(404, 'execucao_nao_encontrada') : comoJson(200, vista(execucao))
    }
    return recusa(404, 'nao_encontrado')
  }

  function escrever(res: ServerResponse, r: Resposta): void {
    res.writeHead(r.status, { ...CABECALHOS_DE_SEGURANCA, 'Content-Type': r.tipo })
    res.end(r.corpo)
  }

  return (req, res) => {
    tratar(req).then(
      (r) => {
        escrever(res, r)
      },
      () => {
        if (res.headersSent) res.end()
        else escrever(res, recusa(500, 'erro_interno'))
      },
    )
  }
}
