import 'server-only'
import { randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import type { SessaoDoAuth } from '@baly/core/conta'
import { chamadorSeguro, criarChamador, criarChamadorPublico } from './chamar.ts'
import type { Chamador, ChamadorPublico } from './chamar.ts'
import { estaNaVercel, fonteDaRequisicao, montarContexto } from './contexto.ts'
import {
  aparelhoValido,
  cookieDoAparelho,
  cookieDoCadastro,
  cookieDoCadastroApagado,
  cookiesDaSessao,
  cookiesParaApagar,
  nomesDosCookies,
} from './cookies.ts'
import type { Area, CookieParaGravar } from './cookies.ts'
import { nucleo } from './nucleo.ts'

/**
 * Sessão e chamadores da requisição (arquitetura do apps/web §1 e §2). O cliente nunca manda `user_id` nem token: o
 * token sai do cookie `HttpOnly` da área, e quem confere se ele vale é o serviço (`getClaims` + banco).
 *
 * Gravar e apagar cookie só funciona em Server Action e Route Handler (regra do Next); num Server Component, o
 * `cookies().set` lança.
 */

async function gravar(lista: readonly CookieParaGravar[]): Promise<void> {
  const jarra = await cookies()
  for (const c of lista) jarra.set(c.nome, c.valor, { ...c.opcoes })
}

/** Grava a sessão que o serviço devolveu (`conta.entrar`, `conta.confirmar`, `equipe.entrarTotp`…). */
export async function gravarSessao(area: Area, sessao: SessaoDoAuth): Promise<void> {
  await gravar(cookiesDaSessao(area, sessao, estaNaVercel()))
}

/** Apaga a sessão da área (sair, sessão encerrada). A da outra área continua. */
export async function apagarSessao(area: Area): Promise<void> {
  await gravar(cookiesParaApagar(area, estaNaVercel()))
}

/** O access token da área, ou `null` (o serviço responde `nao_autenticado`). */
export async function lerToken(area: Area): Promise<string | null> {
  const valor = (await cookies()).get(nomesDosCookies(estaNaVercel())[area].acesso)?.value
  return valor === undefined || valor === '' ? null : valor
}

/** Token do cadastro (`conta criar` → `/verificar`), até o `expira_em` devolvido pelo serviço. */
export async function gravarTokenCadastro(token: string, expiraEm: string): Promise<void> {
  await gravar([cookieDoCadastro(token, expiraEm, Date.now(), estaNaVercel())])
}

export async function lerTokenCadastro(): Promise<string | null> {
  const valor = (await cookies()).get(nomesDosCookies(estaNaVercel()).cadastro)?.value
  return valor === undefined || valor === '' ? null : valor
}

export async function apagarTokenCadastro(): Promise<void> {
  await gravar([cookieDoCadastroApagado(estaNaVercel())])
}

/**
 * O aparelho da requisição; sem cookie válido, cria um (UUID, `HttpOnly`, 180 dias). Fora de Server Action ou Route
 * Handler o cookie não pode ser criado, e o aparelho fica `null` nesta chamada.
 */
export async function garantirAparelho(): Promise<string | null> {
  const naVercel = estaNaVercel()
  const jarra = await cookies()
  const atual = aparelhoValido(jarra.get(nomesDosCookies(naVercel).aparelho)?.value)
  if (atual !== null) return atual
  const novo = randomUUID()
  try {
    const c = cookieDoAparelho(novo, naVercel)
    jarra.set(c.nome, c.valor, { ...c.opcoes })
    return novo
  } catch {
    return null
  }
}

async function chamadorDaArea(area: Area): Promise<Chamador> {
  const [token, fonte] = await Promise.all([lerToken(area), fonteDaRequisicao()])
  return chamadorSeguro(() => criarChamador(nucleo().deps, token, montarContexto(fonte)))
}

/** Serviços do participante, com o token do cookie `baly_s` (nunca o da equipe). */
export function participante(): Promise<Chamador> {
  return chamadorDaArea('participante')
}

/** Serviços da equipe, com o token do cookie `baly_eq_s` (nunca o do participante). */
export function equipe(): Promise<Chamador> {
  return chamadorDaArea('equipe')
}

/**
 * Serviços sem usuário chamados por uma ação (cadastro, entrar, recuperar, `admin entrar`): o contexto da requisição,
 * com o aparelho criado na hora se ainda não existir (é na primeira ação que o participante ganha o cookie).
 */
export async function anonimo(): Promise<ChamadorPublico> {
  const [fonte, aparelho] = await Promise.all([fonteDaRequisicao(), garantirAparelho()])
  return chamadorSeguro(() =>
    criarChamadorPublico(nucleo().deps, { ...montarContexto(fonte), aparelho: aparelho ?? null }),
  )
}
