/**
 * O tratador HTTP do app provisório (só no dev). Toda requisição passa por:
 *
 * 1. **Host** igual a `127.0.0.1:<porta>` ou `localhost:<porta>` (contra DNS rebinding), senão 403;
 * 2. arquivos só de uma lista fixa (sem caminho vindo do navegador); a página leva o token desta execução;
 * 3. na API (só `POST`): token no cabeçalho `X-App-Token` (em tempo constante), `Origin` da própria página,
 *    `Sec-Fetch-Site` (quando o navegador manda) e corpo JSON de até 16 KB;
 * 4. `POST /api/acao {acao, persona, dados}`: a ação precisa estar na lista branca; volta `{ok, dados|erro, passos}`,
 *    limpo pela última barreira (`limparSaida`);
 * 5. `POST /api/foto {acao:'auditor.foto', persona, dados:{id, foto_id}}`: os bytes JPEG da foto do cupom (a URL
 *    assinada fica no servidor).
 *
 * Testes: `http.test.ts`.
 */
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { RespostaDaAcao } from './acoes.ts'
import { CABECALHOS_DE_SEGURANCA, hostPermitido, limparSaida, origemPermitida, tokenConfere } from './seguranca.ts'

export interface Executor {
  readonly acoes: ReadonlySet<string>
  acao(nome: string, persona: string | null, dados: Readonly<Record<string, unknown>>): Promise<RespostaDaAcao>
  foto(
    persona: string | null,
    dados: Readonly<Record<string, unknown>>,
  ): Promise<
    { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly resposta: RespostaDaAcao }
  >
}

export interface OpcoesDoTratador {
  /** Gerado a cada início do servidor; vai embutido na página e volta no cabeçalho `X-App-Token`. */
  readonly token: string
  readonly porta: number
  readonly pastaPublica: string
  readonly executor: Executor
}

const ARQUIVOS: ReadonlyMap<string, { readonly arquivo: string; readonly tipo: string }> = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
])

const MARCA_DO_TOKEN = '__TOKEN_DO_APP__'
export const CORPO_MAXIMO = 16 * 1024
const NOME_DA_ACAO = /^(?:app|cliente|auditor)\.[a-zA-Z]{2,30}$/
const PERSONA = /^[a-z0-9][a-z0-9-]{0,40}$/

interface Resposta {
  readonly status: number
  readonly corpo: string | Uint8Array
  readonly tipo: string
}

const comoJson = (status: number, corpo: unknown): Resposta => ({
  status,
  corpo: JSON.stringify(corpo),
  tipo: 'application/json; charset=utf-8',
})

const recusa = (status: number, erro: string, mensagem: string): Resposta =>
  comoJson(status, { ok: false, erro, mensagem, passos: [] })

export type PedidoLido =
  | {
      readonly ok: true
      readonly acao: string
      readonly persona: string | null
      readonly dados: Readonly<Record<string, unknown>>
    }
  | { readonly ok: false; readonly erro: string }

const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

/** `{acao, persona?, dados?}`: ação no formato `cliente.x`/`auditor.x`, persona com cara de rótulo, dados objeto. */
export function lerPedido(texto: string): PedidoLido {
  let bruto: unknown
  try {
    bruto = JSON.parse(texto)
  } catch {
    return { ok: false, erro: 'json_invalido' }
  }
  if (!ehObjeto(bruto)) return { ok: false, erro: 'pedido_invalido' }
  const { acao, persona = null, dados = {} } = bruto
  if (typeof acao !== 'string' || !NOME_DA_ACAO.test(acao)) return { ok: false, erro: 'acao_invalida' }
  if (persona !== null && (typeof persona !== 'string' || !PERSONA.test(persona))) {
    return { ok: false, erro: 'persona_invalida' }
  }
  if (!ehObjeto(dados)) return { ok: false, erro: 'dados_invalidos' }
  return { ok: true, acao, persona, dados }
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

export function criarTratador(opcoes: OpcoesDoTratador): (req: IncomingMessage, res: ServerResponse) => void {
  function arquivo(caminho: string): Resposta {
    const entrada = ARQUIVOS.get(caminho)
    if (entrada === undefined) return recusa(404, 'nao_encontrado', 'Página não encontrada.')
    let conteudo: string
    try {
      conteudo = readFileSync(join(opcoes.pastaPublica, entrada.arquivo), 'utf8')
    } catch {
      return recusa(404, 'nao_encontrado', 'Página não encontrada.')
    }
    if (caminho === '/') conteudo = conteudo.split(MARCA_DO_TOKEN).join(opcoes.token)
    return { status: 200, corpo: conteudo, tipo: entrada.tipo }
  }

  /** As conferências de toda chamada da API: token, origem, tipo e tamanho do corpo, formato do pedido. */
  async function pedidoDaApi(req: IncomingMessage): Promise<PedidoLido | Resposta> {
    if (!tokenConfere(req.headers['x-app-token'], opcoes.token)) {
      return recusa(403, 'token_recusado', 'Token recusado: recarregue a página (o servidor reiniciou?).')
    }
    if (!origemPermitida(req.headers.origin, opcoes.porta)) return recusa(403, 'origem_recusada', 'Origem recusada.')
    const site = req.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin') return recusa(403, 'origem_recusada', 'Origem recusada.')
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return recusa(415, 'tipo_invalido', 'O corpo precisa ser JSON.')
    }
    const corpo = await lerCorpo(req)
    if (corpo === null) return recusa(413, 'corpo_grande_demais', 'Pedido grande demais.')
    return lerPedido(corpo)
  }

  async function api(caminho: string, req: IncomingMessage): Promise<Resposta> {
    if (caminho !== '/api/acao' && caminho !== '/api/foto') return recusa(404, 'nao_encontrado', 'Rota desconhecida.')
    const pedido = await pedidoDaApi(req)
    if ('status' in pedido) return pedido
    if (!pedido.ok) return recusa(400, pedido.erro, 'Pedido em formato inesperado.')
    if (caminho === '/api/foto') {
      if (pedido.acao !== 'auditor.foto') return recusa(400, 'acao_desconhecida', 'Ação fora da lista.')
      const r = await opcoes.executor.foto(pedido.persona, pedido.dados)
      if (!r.ok) return comoJson(200, limparSaida(r.resposta))
      return { status: 200, corpo: r.bytes, tipo: 'image/jpeg' }
    }
    if (!opcoes.executor.acoes.has(pedido.acao)) return recusa(400, 'acao_desconhecida', 'Ação fora da lista.')
    const r = await opcoes.executor.acao(pedido.acao, pedido.persona, pedido.dados)
    return comoJson(200, limparSaida(r))
  }

  async function tratar(req: IncomingMessage): Promise<Resposta> {
    // 1. Host: antes de qualquer outra coisa (inclusive da página, que leva o token).
    if (!hostPermitido(req.headers.host, opcoes.porta)) {
      return { status: 403, corpo: 'Host recusado.', tipo: 'text/plain; charset=utf-8' }
    }
    const caminho = (req.url ?? '/').split('?')[0] ?? '/'
    const metodo = req.method ?? 'GET'
    if (caminho.startsWith('/api/')) {
      if (metodo !== 'POST') return recusa(405, 'metodo_nao_permitido', 'A API só aceita POST.')
      return api(caminho, req)
    }
    if (metodo !== 'GET' && metodo !== 'HEAD') return recusa(405, 'metodo_nao_permitido', 'Método não permitido.')
    return arquivo(caminho)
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
        else escrever(res, recusa(500, 'erro_interno', 'Erro interno do servidor do app.'))
      },
    )
  }
}
