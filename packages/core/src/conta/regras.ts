import type { Sinais } from '../cripto/sinais.ts'
import { segundosAteVirar } from '../nucleo/contadores.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import type { ChamadorSemSessao, ResultadoSql } from '../nucleo/servico.ts'
import { emailCanonico } from './email.ts'
import type { SessaoDoAuth } from './esquemas.ts'

/** Regras de tempo e contadores da conta (S-01; CONTRATO-TELAS V2, E2). */

/** Resposta e tempo iguais em criar, reenviar, entrar e recuperar: ninguÃ©m mede quem existe. */
export const TEMPO_MINIMO_MS = 1000
export const INTERVALO_DE_REENVIO_S = 60
/** Validade do cÃ³digo no Auth (alvo do `config push`, P-005). */
export const VALIDADE_DO_CODIGO_S = 600
export const VALIDADE_DO_CADASTRO_MS = 24 * 3600_000
export const ENVIOS_POR_HORA = 3
export const ENVIOS_POR_DIA = 5
export const TENTATIVAS_POR_CODIGO = 5

/** Roda a aÃ§Ã£o e sÃ³ responde depois de `ms`, dÃª certo, dÃª errado ou lance. */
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

/** Contadores de e-mails enviados por caixa de e-mail, os mesmos no cadastro, no reenvio e na recuperaÃ§Ã£o. */
// SÃ³ letras e `_`: Ã© o formato do prefixo que o `rate_hit_srv` aceita.
export const USO_ENVIO_60S = 'envio_email_intervalo'
export const USO_ENVIO_HORA = 'envio_email_hora'
export const USO_ENVIO_DIA = 'envio_email_dia'

type ChamadorDeContador = ChamadorSemSessao<'rate_hit_srv'>

/** Um acerto no contador; `true` = ainda dentro do limite. Erro do banco sobe como falha (falha fechado). */
async function bater(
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

/** SÃ³ conta o envio de 60 s (o `conta criar` envia o 1Âº cÃ³digo e nÃ£o pode responder diferente). */
export async function contarEnvioDoCadastro(sql: ChamadorDeContador, sinais: Sinais, email: string) {
  const r = await bater(sql, sinais.chave(USO_ENVIO_60S, emailCanonico(email)), 1, INTERVALO_DE_REENVIO_S)
  return r.ok ? ok(null) : r
}

/**
 * Reenvio do cÃ³digo e pedido de recuperaÃ§Ã£o: 60 s entre envios (`aguarde_reenvio`), 3 por hora e 5 por dia
 * (`limite_reenvios`), por caixa de e-mail e contados mesmo sem conta ou cadastro (S01-06, sem enumeraÃ§Ã£o).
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
  for (const [uso, limite, janela_s] of [
    [USO_ENVIO_HORA, ENVIOS_POR_HORA, 3600],
    [USO_ENVIO_DIA, ENVIOS_POR_DIA, 86_400],
  ] as const) {
    const r = await bater(sql, sinais.chave(uso, canonico), limite, janela_s)
    if (!r.ok) return r
    if (!r.dados) return falha('limite_reenvios', { aguarde_s: segundosAteVirar(janela_s) })
  }
  return ok(null)
}

/** Tentativas de um cÃ³digo: o 6Âº acerto do contador (5 erros) invalida o cÃ³digo sem chamar o Auth (S01-07). */
export async function contarTentativaDeCodigo(
  sql: ChamadorDeContador,
  chave: string,
  janela_s = 86_400,
): Promise<Resultado<null, CodigoErro>> {
  const r = await bater(sql, chave, TENTATIVAS_POR_CODIGO, janela_s)
  if (!r.ok) return r
  return r.dados ? ok(null) : falha('codigo_invalidado')
}

// â”€â”€ Auth â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** O que o serviÃ§o lÃª de um erro do Auth: sÃ³ status, cÃ³digo e nome (a mensagem pode ecoar o que foi enviado). */
export interface ErroDoAuth {
  readonly name?: string | undefined
  readonly status?: number | undefined
  readonly code?: string | undefined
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

/** Registro sem dado pessoal: o status e o cÃ³digo do Auth, nunca a mensagem. */
export function detalheDoAuth(acao: string, erro: ErroDoAuth): string {
  const codigo = /^[a-z_]{2,60}$/.test(erro.code ?? '') ? (erro.code ?? '') : 'sem_codigo'
  return `${acao}: ${String(erro.status ?? '?')} ${codigo}`
}

/** A sessÃ£o que o Auth devolveu, no formato da saÃ­da (sÃ³ para o adaptador). */
export function sessaoDoAuth(sessao: {
  access_token: string
  refresh_token: string
  expires_at?: number | undefined
  expires_in?: number | undefined
}): SessaoDoAuth {
  const expira = sessao.expires_at ?? Math.floor(Date.now() / 1000) + (sessao.expires_in ?? 3600)
  return { access_token: sessao.access_token, refresh_token: sessao.refresh_token, expira_em: expira }
}
