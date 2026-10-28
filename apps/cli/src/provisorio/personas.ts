/**
 * As personas do app provisório: participantes (`cliente-<8 hex>`) e auditores de teste (`auditor-<8 hex>`), cada um
 * num arquivo de sessão no formato da CLI (`contaSessao.ts`, versão 1), fora do repositório e só com contas
 * `@teste.local`. A página escolhe a persona pelo rótulo; o servidor confere o formato e lê o arquivo. Tokens, senha de
 * teste e token do cadastro nunca saem daqui para o navegador.
 */
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { FonteDeEnv } from '@baly/core/config'
import type { Contexto } from '@baly/core/nucleo'
import {
  contextoDoServico,
  contextoSintetico,
  gravarSessao,
  lerSessao,
  pastaDeSessoes,
} from '../comandos/contaSessao.ts'
import type { SessaoDaCli } from '../comandos/contaSessao.ts'
import { ErroDeUso } from '../saida.ts'

/** A "frente" das sessões do app: `%LOCALAPPDATA%\baly-cli\sessoes\app-provisorio\`. */
export const FRENTE_DO_APP = 'app-provisorio'
export const USER_AGENT_DO_APP = 'baly-app-provisorio/1'

export type TipoDePersona = 'cliente' | 'auditor'

const ROTULO: Readonly<Record<TipoDePersona, RegExp>> = {
  cliente: /^cliente-[0-9a-f]{8}$/,
  auditor: /^auditor-[0-9a-f]{8}$/,
}

export function pastasDoApp(fonte: FonteDeEnv): { clientes: string; equipe: string } {
  const base = pastaDeSessoes({ ...fonte, BALY_CLI_FRENTE: FRENTE_DO_APP })
  return { clientes: base, equipe: join(base, 'equipe') }
}

export function novoRotulo(tipo: TipoDePersona): string {
  return `${tipo}-${randomBytes(4).toString('hex')}`
}

/** O rótulo que veio da página, só no formato do tipo pedido (nada de caminho). */
export function exigirRotulo(valor: string | null, tipo: TipoDePersona): string {
  if (valor === null || !ROTULO[tipo].test(valor)) {
    throw new ErroDeUso(
      tipo === 'cliente'
        ? 'Escolha ou crie um participante primeiro.'
        : 'Escolha ou crie um auditor de teste primeiro.',
    )
  }
  return valor
}

/** Contexto sintético próprio da persona (IP de documentação, aparelho sorteado), com o user-agent do app. */
export function contextoNovo(): SessaoDaCli['contexto'] {
  return { ...contextoSintetico(), user_agent: USER_AGENT_DO_APP }
}

export interface PersonaComSessao {
  readonly rotulo: string
  readonly sessao: SessaoDaCli
  readonly ctx: Contexto
  /** Access token guardado, ou `null` (o serviço responde `nao_autenticado`). */
  readonly token: string | null
}

/** A persona escolhida, com o contexto e o token. Sem arquivo → erro de uso. */
export function abrirPersona(pasta: string, rotulo: string): PersonaComSessao {
  const sessao = lerSessao(pasta, rotulo)
  if (sessao === null) throw new ErroDeUso('Esta persona não existe mais nesta máquina: escolha ou crie outra.')
  return { rotulo, sessao, ctx: contextoDoServico(sessao.contexto), token: sessao.sessao?.access_token ?? null }
}

/** Regrava a persona sem os tokens (depois de sair ou de redefinir a senha). */
export function tirarTokens(pasta: string, persona: PersonaComSessao): void {
  const { sessao } = persona
  gravarSessao(pasta, persona.rotulo, {
    versao: 1,
    email: sessao.email,
    user_id: sessao.user_id,
    contexto: sessao.contexto,
    ...(sessao.senha_de_teste === undefined ? {} : { senha_de_teste: sessao.senha_de_teste }),
  })
}

export interface ResumoDaPersona {
  readonly rotulo: string
  readonly email: string
  /** `pendente` = cadastro criado, falta confirmar o e-mail; `ativa` = há token não vencido. */
  readonly situacao: 'pendente' | 'ativa' | 'vencida' | 'sem_sessao'
  readonly sessao_expira_em: string | null
  readonly tem_senha_guardada: boolean
  readonly atualizada_em: string
}

export function resumoDaPersona(rotulo: string, sessao: SessaoDaCli, agora: number = Date.now()): ResumoDaPersona {
  const expira = sessao.sessao?.expira_em
  let situacao: ResumoDaPersona['situacao'] = 'sem_sessao'
  if (sessao.token_cadastro !== undefined && sessao.sessao === undefined) situacao = 'pendente'
  else if (expira !== undefined) situacao = expira * 1000 > agora ? 'ativa' : 'vencida'
  return {
    rotulo,
    email: sessao.email,
    situacao,
    sessao_expira_em: expira === undefined ? null : new Date(expira * 1000).toISOString(),
    tem_senha_guardada: sessao.senha_de_teste !== undefined,
    atualizada_em: sessao.atualizada_em,
  }
}

/** As personas do tipo pedido na pasta, da mais recente para a mais antiga. Arquivo estragado é ignorado. */
export function listarPersonas(pasta: string, tipo: TipoDePersona, agora: number = Date.now()): ResumoDaPersona[] {
  let nomes: string[]
  try {
    nomes = readdirSync(pasta)
  } catch {
    return []
  }
  const resumos: ResumoDaPersona[] = []
  for (const nome of nomes) {
    if (!nome.endsWith('.json') || nome.endsWith('.totp.json')) continue
    const rotulo = nome.slice(0, -'.json'.length)
    if (!ROTULO[tipo].test(rotulo)) continue
    try {
      const sessao = lerSessao(pasta, rotulo)
      if (sessao !== null) resumos.push(resumoDaPersona(rotulo, sessao, agora))
    } catch {
      // Arquivo estragado ou de conta que não é de teste: fica de fora da lista.
    }
  }
  return resumos.sort((a, b) => b.atualizada_em.localeCompare(a.atualizada_em))
}

/** A persona de cliente que já usa este e-mail (para o "entrar" reaproveitar o arquivo e o contexto). */
export function personaDoEmail(pasta: string, email: string): string | null {
  const achada = listarPersonas(pasta, 'cliente').find((p) => p.email === email)
  return achada?.rotulo ?? null
}
