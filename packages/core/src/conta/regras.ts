import type { Sinais } from '../cripto/sinais.ts'
import type { AuthSessao } from '../db/authSessao.ts'
import { segundosAteVirar } from '../nucleo/contadores.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Falha, Resultado } from '../nucleo/erros.ts'
import type { ChamadorSemSessao, ResultadoSql } from '../nucleo/servico.ts'
import { emailCanonico } from './email.ts'
import type { SessaoDoAuth } from './esquemas.ts'

/** Regras de tempo e contadores da conta (S-01; CONTRATO-TELAS V2, E2). */

/** Resposta e tempo iguais em criar, reenviar, entrar e recuperar: ninguém mede quem existe. */
export const TEMPO_MINIMO_MS = 1000
export const INTERVALO_DE_REENVIO_S = 60
/** Validade do código no Auth (alvo do `config push`, P-005). */
export const VALIDADE_DO_CODIGO_S = 600
export const VALIDADE_DO_CADASTRO_MS = 24 * 3600_000
export const ENVIOS_POR_HORA = 3
export const ENVIOS_POR_DIA = 5
export const TENTATIVAS_POR_CODIGO = 5

/** Roda a ação e só responde depois de `ms`, dê certo, dê errado ou lance. */
export async function comTempoMinimo<T>(ms: number, acao: () => Promise<T>): Promise<T> {
  const inicio = Date.now()
  try {
    return await acao()
  } finally {
    const resta = ms - (Date.now() - inicio)
    if (resta > 0) {
      await new Promise((resolver) => {
        setTimeout(resolver, resta)
      })
    }
  }
}

export const emIso = (ms: number): string => new Date(ms).toISOString()

/** Contadores de e-mails por caixa de e-mail: os 60 s valem no cadastro, no reenvio e na recuperação. */
// Só letras e `_`: é o formato do prefixo que o `rate_hit_srv` aceita.
export const USO_ENVIO_60S = 'envio_email_intervalo'
export const USO_ENVIO_HORA = 'envio_email_hora'
export const USO_ENVIO_DIA = 'envio_email_dia'
/** S-30: o "Crie sua conta" tem contadores próprios, com os mesmos tetos, e não gasta os do reenvio e da recuperação. */
export const USO_CADASTRO_HORA = 'cadastro_email_hora'
export const USO_CADASTRO_DIA = 'cadastro_email_dia'

type ChamadorDeContador = ChamadorSemSessao<'rate_hit_srv'>

/** Um acerto no contador; `true` = ainda dentro do limite. Erro do banco sobe como falha (falha fechado). */
export async function bater(
  sql: ChamadorDeContador,
  chave: string,
  limite: number,
  janela_s: number,
): Promise<Resultado<boolean, CodigoErro>> {
  const r: ResultadoSql = await sql.chamar('rate_hit_srv', {
    p_chave: chave,
    p_limite: limite,
    p_janela: `${String(janela_s)} seconds`,
  })
  if (!r.ok) return r
  return typeof r.dados === 'boolean' ? ok(r.dados) : falha('erro_interno')
}

/**
 * Hora e dia em sequência, por caixa de e-mail, como no reenvio: o dia só conta se a hora passar, e insistir na hora
 * bloqueada não gasta o dia. A recusa (`recusa`) traz a espera até a janela virar; `aoRecusar` recebe o uso.
 */
async function contarHoraEDia(
  sql: ChamadorDeContador,
  sinais: Sinais,
  canonico: string,
  usos: readonly [hora: string, dia: string],
  recusa: 'limite_reenvios' | 'limite_excedido',
  aoRecusar?: (uso: string) => void,
): Promise<Resultado<null, CodigoErro>> {
  for (const [uso, limite, janela_s] of [
    [usos[0], ENVIOS_POR_HORA, 3600],
    [usos[1], ENVIOS_POR_DIA, 86_400],
  ] as const) {
    const r = await bater(sql, sinais.chave(uso, canonico), limite, janela_s)
    if (!r.ok) return r
    if (!r.dados) {
      aoRecusar?.(uso)
      return falha(recusa, { aguarde_s: segundosAteVirar(janela_s) })
    }
  }
  return ok(null)
}

/**
 * "Crie sua conta" (S-30): 3 por hora e 5 por dia por caixa de e-mail, nos contadores próprios do formulário, tocados
 * do mesmo jeito em qualquer estado da conta (sem enumeração). Recusa → `limite_excedido` com a espera, e uma linha no
 * registro com o uso, sem dado pessoal (P-388: a recusa no hook `limite` não deixava rastro).
 */
export function contarFormulario(
  sql: ChamadorDeContador,
  sinais: Sinais,
  email: string,
  registrar: (detalhe: string) => void,
): Promise<Resultado<null, CodigoErro>> {
  return contarHoraEDia(
    sql,
    sinais,
    emailCanonico(email),
    [USO_CADASTRO_HORA, USO_CADASTRO_DIA],
    'limite_excedido',
    (uso) => {
      registrar(`limite: ${uso}`)
    },
  )
}

/** Só conta o envio de 60 s (o `conta criar` envia o 1º código e não pode responder diferente). */
export async function contarEnvioDoCadastro(sql: ChamadorDeContador, sinais: Sinais, email: string) {
  const r = await bater(sql, sinais.chave(USO_ENVIO_60S, emailCanonico(email)), 1, INTERVALO_DE_REENVIO_S)
  return r.ok ? ok(null) : r
}

/**
 * Reenvio do código e pedido de recuperação: 60 s entre envios (`aguarde_reenvio`), 3 por hora e 5 por dia
 * (`limite_reenvios`), por caixa de e-mail e contados mesmo sem conta ou cadastro (S01-06, sem enumeração).
 */
export async function contarEnvio(
  sql: ChamadorDeContador,
  sinais: Sinais,
  email: string,
): Promise<Resultado<null, CodigoErro>> {
  const canonico = emailCanonico(email)
  const intervalo = await bater(sql, sinais.chave(USO_ENVIO_60S, canonico), 1, INTERVALO_DE_REENVIO_S)
  if (!intervalo.ok) return intervalo
  if (!intervalo.dados) return falha('aguarde_reenvio', { aguarde_s: segundosAteVirar(INTERVALO_DE_REENVIO_S) })
  return contarHoraEDia(sql, sinais, canonico, [USO_ENVIO_HORA, USO_ENVIO_DIA], 'limite_reenvios')
}

/** Tentativas de um código: o 6º acerto do contador (5 erros) invalida o código sem chamar o Auth (S01-07). */
export async function contarTentativaDeCodigo(
  sql: ChamadorDeContador,
  chave: string,
  janela_s = 86_400,
): Promise<Resultado<null, CodigoErro>> {
  const r = await bater(sql, chave, TENTATIVAS_POR_CODIGO, janela_s)
  if (!r.ok) return r
  return r.dados ? ok(null) : falha('codigo_invalidado')
}

/**
 * Tentativas de entrar por chave (e-mail + faixa), contadas **antes** do Auth. O bloqueio de 5 falhas só conta depois
 * da resposta do Auth: em paralelo, todas as tentativas passariam da leitura dele. O teto fica acima das 5 falhas
 * para não mudar o caminho normal (e para quem entra algumas vezes seguidas da mesma rede).
 */
export const TENTATIVAS_DE_LOGIN = 10
export const JANELA_DO_LOGIN_S = 900

export async function contarTentativaDeLogin(
  sql: ChamadorDeContador,
  chave: string,
): Promise<Resultado<null, CodigoErro>> {
  const r = await bater(sql, chave, TENTATIVAS_DE_LOGIN, JANELA_DO_LOGIN_S)
  if (!r.ok) return r
  return r.dados ? ok(null) : falha('acesso_bloqueado', { aguarde_s: segundosAteVirar(JANELA_DO_LOGIN_S) })
}

// ── Auth ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** O que o serviço lê de um erro do Auth: só status, código e nome (a mensagem pode ecoar o que foi enviado). */
export interface ErroDoAuth {
  readonly name?: string | undefined
  readonly status?: number | undefined
  readonly code?: string | undefined
  /** Só no `weak_password` (`AuthWeakPasswordError` do supabase-js): `length`, `characters` ou `pwned`. */
  readonly reasons?: readonly string[] | undefined
}

export type TipoDeErroDoAuth =
  'pausado' | 'limite' | 'credenciais' | 'codigo' | 'senha_fraca' | 'email_invalido' | 'outro'

export function classificarErroDoAuth(erro: ErroDoAuth): TipoDeErroDoAuth {
  const codigo = erro.code ?? ''
  if (erro.name === 'AuthRetryableFetchError' || (erro.status ?? 0) >= 500) return 'pausado'
  if (erro.status === 429 || codigo.startsWith('over_')) return 'limite'
  if (codigo === 'invalid_credentials' || codigo === 'email_not_confirmed') return 'credenciais'
  if (codigo === 'otp_expired' || codigo === 'otp_disabled' || codigo === 'bad_jwt') return 'codigo'
  if (codigo === 'weak_password' || codigo === 'same_password') return 'senha_fraca'
  if (codigo === 'email_address_invalid' || codigo === 'validation_failed') return 'email_invalido'
  return 'outro'
}

/**
 * S-29 (P-374): o código do campo para a senha que o Auth recusou. `pwned` é a senha que aparece em vazamentos (HIBP,
 * ligado na produção); a tela dizia "Use 8+ caracteres…" logo abaixo do medidor que tinha aprovado a senha, e a pessoa
 * repetia a mesma até o "Muitas tentativas". Os outros motivos continuam `senha_fraca`.
 */
export function codigoDaSenhaRecusada(erro: ErroDoAuth): 'senha_vazada' | 'senha_fraca' {
  return erro.code === 'weak_password' && (erro.reasons ?? []).includes('pwned') ? 'senha_vazada' : 'senha_fraca'
}

/** Registro sem dado pessoal: o status e o código do Auth, nunca a mensagem. */
export function detalheDoAuth(acao: string, erro: ErroDoAuth): string {
  const codigo = /^[a-z_]{2,60}$/.test(erro.code ?? '') ? (erro.code ?? '') : 'sem_codigo'
  return `${acao}: ${String(erro.status ?? '?')} ${codigo}`
}

/**
 * Token que o Auth acabou de emitir e não passou na `getClaims`: a sessão dele é encerrada (nunca fica aberta sem
 * dono no adaptador) e a resposta é `erro_interno`.
 */
export async function encerrarSemVerificar(
  ajuda: { auth: () => AuthSessao; registrar: (detalhe: string) => void },
  token: string,
): Promise<Falha<'erro_interno'>> {
  const { error } = await ajuda.auth().admin.signOut(token, 'local')
  if (error !== null) ajuda.registrar(detalheDoAuth('signOut', error))
  return falha('erro_interno')
}

/** A sessão que o Auth devolveu, no formato da saída (só para o adaptador). */
export function sessaoDoAuth(sessao: {
  access_token: string
  refresh_token: string
  expires_at?: number | undefined
  expires_in?: number | undefined
}): SessaoDoAuth {
  const expira = sessao.expires_at ?? Math.floor(Date.now() / 1000) + (sessao.expires_in ?? 3600)
  return { access_token: sessao.access_token, refresh_token: sessao.refresh_token, expira_em: expira }
}
