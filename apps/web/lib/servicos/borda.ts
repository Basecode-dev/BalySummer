import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { conta } from '@baly/core/conta'
import type { SessaoDoAuth } from '@baly/core/conta'
import type { CodigoErro, Contexto, Resultado } from '@baly/core/nucleo'
import { CABECALHOS_DO_PAINEL, CABECALHOS_PRIVADOS, cspComNonce, origemSupabaseDaCsp } from '../cabecalhos.ts'
import { montarContexto } from './contexto.ts'
import { aparelhoValido, cookieDoAparelho, cookiesDaSessao, cookiesParaApagar, nomesDosCookies } from './cookies.ts'
import type { Area, CookieParaGravar } from './cookies.ts'
import { nucleo } from './nucleo.ts'
import { LOGIN } from './tratar.ts'

/**
 * A borda (`proxy.ts`, só em `/app` e `/admin`; arquitetura do apps/web §2 e §4). **Não autoriza nada**: quem confere
 * a sessão é o serviço. Ela só:
 *
 * 1. põe a CSP com nonce (na requisição, para o Next aplicar o nonce nos scripts, e na resposta);
 * 2. renova a sessão da área quando o access token está a menos de 2 min de vencer (`conta.renovar`), gravando os
 *    cookies novos na requisição (a página já lê o token novo) e na resposta;
 * 3. por conveniência, manda um GET sem sessão (ou com a sessão recusada) para o login da área. POST passa sempre: a
 *    Server Action responde `nao_autenticado` pelo serviço;
 * 4. cria o cookie do aparelho, se faltar.
 *
 * Falha passageira na renovação (Auth fora, limite) não derruba ninguém: os cookies ficam e o serviço decide.
 */

export const LIMIAR_DE_RENOVACAO_S = 120

/** Do painel, estas abrem sem a sessão completa (a entrada, o TOTP e o convite). */
const ROTAS_LIVRES_DO_PAINEL = ['/admin/entrar', '/admin/mfa', '/admin/convite']

/** Rotas com o leitor de QR em WebAssembly: `'wasm-unsafe-eval'` só nelas. */
const ROTAS_COM_WASM = [/^\/app\/cupom(\/reenviar\/[^/]+)?\/?$/, /^\/admin\/moderacao\/[^/]+\/?$/]

/** Recusas que querem dizer "esta sessão acabou": os cookies da área saem. */
const SESSAO_ACABOU: ReadonlySet<CodigoErro> = new Set(['sessao_encerrada', 'nao_autenticado', 'entrada_invalida'])

export type Renovar = (refreshToken: string, ctx: Contexto) => Promise<Resultado<{ sessao: SessaoDoAuth }, CodigoErro>>

export interface DependenciasDaBorda {
  readonly naVercel: boolean
  readonly desenvolvimento: boolean
  readonly origemSupabase: () => string | null
  readonly agoraMs: () => number
  readonly nonce: () => string
  readonly aparelho: () => string
  readonly renovar: Renovar
}

export function areaDaRota(caminho: string): Area | null {
  if (caminho === '/app' || caminho.startsWith('/app/')) return 'participante'
  if (caminho === '/admin' || caminho.startsWith('/admin/')) return 'equipe'
  return null
}

function rotaLivre(caminho: string): boolean {
  return ROTAS_LIVRES_DO_PAINEL.some((rota) => caminho === rota || caminho.startsWith(`${rota}/`))
}

/**
 * Segundos até o `exp` do JWT, lido **sem verificar** (só para decidir se renova; quem verifica é o serviço).
 * `null` se o token não tem o formato.
 */
export function segundosAteVencer(token: string, agoraMs: number): number | null {
  const corpo = token.split('.')[1]
  if (corpo === undefined || corpo.length > 4096) return null
  try {
    const dados: unknown = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'))
    if (typeof dados !== 'object' || dados === null || !('exp' in dados)) return null
    const exp = dados.exp
    return typeof exp === 'number' && Number.isFinite(exp) ? exp - Math.floor(agoraMs / 1000) : null
  } catch {
    return null
  }
}

type Desfecho =
  | { readonly tipo: 'segue' }
  | { readonly tipo: 'renovada'; readonly cookies: readonly CookieParaGravar[] }
  | { readonly tipo: 'encerrada'; readonly cookies: readonly CookieParaGravar[] }

async function decidirSessao(request: NextRequest, area: Area, deps: DependenciasDaBorda): Promise<Desfecho> {
  const nomes = nomesDosCookies(deps.naVercel)[area]
  const acesso = request.cookies.get(nomes.acesso)?.value ?? ''
  const renovacao = request.cookies.get(nomes.renovacao)?.value ?? ''
  if (renovacao === '') return { tipo: 'segue' }
  const resta = acesso === '' ? null : segundosAteVencer(acesso, deps.agoraMs())
  if (resta !== null && resta >= LIMIAR_DE_RENOVACAO_S) return { tipo: 'segue' }

  let r: Awaited<ReturnType<Renovar>>
  try {
    const ctx = montarContexto({
      cabecalho: (nome) => request.headers.get(nome),
      aparelho: request.cookies.get(nomesDosCookies(deps.naVercel).aparelho)?.value,
      naVercel: deps.naVercel,
    })
    r = await deps.renovar(renovacao, ctx)
  } catch {
    // Sem ambiente ou IP inválido na Vercel: passageiro para a borda; o serviço da página falha fechado.
    return { tipo: 'segue' }
  }
  if (r.ok) return { tipo: 'renovada', cookies: cookiesDaSessao(area, r.dados.sessao, deps.naVercel) }
  if (SESSAO_ACABOU.has(r.erro)) return { tipo: 'encerrada', cookies: cookiesParaApagar(area, deps.naVercel) }
  return { tipo: 'segue' }
}

function temSessao(request: NextRequest, area: Area, naVercel: boolean): boolean {
  const nomes = nomesDosCookies(naVercel)[area]
  return (
    (request.cookies.get(nomes.acesso)?.value ?? '') !== '' ||
    (request.cookies.get(nomes.renovacao)?.value ?? '') !== ''
  )
}

function aplicarCabecalhos(resposta: NextResponse, area: Area, csp: string): void {
  resposta.headers.set('Content-Security-Policy', csp)
  for (const { key, value } of CABECALHOS_PRIVADOS) resposta.headers.set(key, value)
  if (area === 'equipe') for (const { key, value } of CABECALHOS_DO_PAINEL) resposta.headers.set(key, value)
}

function gravarNaResposta(resposta: NextResponse, lista: readonly CookieParaGravar[]): void {
  for (const c of lista) resposta.cookies.set(c.nome, c.valor, { ...c.opcoes })
}

export async function tratarBorda(
  request: NextRequest,
  deps: DependenciasDaBorda = dependenciasReais(),
): Promise<NextResponse> {
  const caminho = request.nextUrl.pathname
  const area = areaDaRota(caminho)
  if (area === null) return NextResponse.next()

  const nonce = deps.nonce()
  const csp = cspComNonce({
    nonce,
    desenvolvimento: deps.desenvolvimento,
    naVercel: deps.naVercel,
    origemSupabase: deps.origemSupabase(),
    wasm: ROTAS_COM_WASM.some((rota) => rota.test(caminho)),
  })
  const navegacao = request.method === 'GET' || request.method === 'HEAD'
  const livre = area === 'equipe' && rotaLivre(caminho)

  const desfecho = await decidirSessao(request, area, deps)
  const semSessao = desfecho.tipo === 'encerrada' || !temSessao(request, area, deps.naVercel)

  if (semSessao && navegacao && !livre) {
    const resposta = NextResponse.redirect(new URL(LOGIN[area], request.url), 307)
    aplicarCabecalhos(resposta, area, csp)
    if (desfecho.tipo === 'encerrada') gravarNaResposta(resposta, desfecho.cookies)
    return resposta
  }

  // Os cookies novos (ou apagados) valem já nesta requisição: a página e a ação leem o que a resposta vai gravar.
  const gravar: CookieParaGravar[] = desfecho.tipo === 'segue' ? [] : [...desfecho.cookies]
  const nomeDoAparelho = nomesDosCookies(deps.naVercel).aparelho
  if (aparelhoValido(request.cookies.get(nomeDoAparelho)?.value) === null) {
    gravar.push(cookieDoAparelho(deps.aparelho(), deps.naVercel))
  }
  for (const c of gravar) {
    if (c.valor === '') request.cookies.delete(c.nome)
    else request.cookies.set(c.nome, c.valor)
  }

  const cabecalhos = new Headers(request.headers)
  cabecalhos.set('x-nonce', nonce)
  cabecalhos.set('Content-Security-Policy', csp)
  const resposta = NextResponse.next({ request: { headers: cabecalhos } })
  aplicarCabecalhos(resposta, area, csp)
  gravarNaResposta(resposta, gravar)
  return resposta
}

/** As dependências de verdade: ambiente do processo, relógio, `crypto` e o `conta.renovar` do núcleo. */
export function dependenciasReais(): DependenciasDaBorda {
  return {
    naVercel: process.env.VERCEL === '1',
    desenvolvimento: process.env.NODE_ENV === 'development',
    origemSupabase: () => {
      try {
        return origemSupabaseDaCsp(nucleo().env.SUPABASE_URL)
      } catch {
        return null
      }
    },
    agoraMs: Date.now,
    nonce: () => randomBytes(18).toString('base64'),
    aparelho: randomUUID,
    renovar: (refresh_token, ctx) => conta.renovar(nucleo().deps, { entrada: { refresh_token }, ctx }),
  }
}
