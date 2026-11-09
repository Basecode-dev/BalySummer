import { z } from 'zod'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { conteudoDoEmail } from './modelos.ts'

/**
 * `job enviar-emails` (migração resgate_confirmado): esvazia, em lotes, a fila de saída de e-mails
 * (`private.email_saida`). O banco diz o que sai (`email_saida_reservar`: reserva um lote com o e-mail do destinatário
 * lido do Auth só nessa resposta) e guarda o resultado (`email_saida_marcar`); o envio é do transporte injetado (na
 * produção, o SMTP escolhido (Google ou Resend) em `email/smtp.ts`; nos testes e na CLI, um dublê). Sem transporte (SMTP não
 * configurado: dev e testes), o job não reserva nada e devolve `smtp_nao_configurado`: a fila fica como está.
 *
 * Cada e-mail aceito é marcado na hora (se o job cair no meio, no máximo o e-mail em curso sai de novo quando a
 * reserva vencer, em 10 min). Falha de conexão, autenticação ou limite do servidor interrompe o lote: o que não foi
 * tentado volta para a fila sem contar tentativa (`devolvido`). Destinatário recusado de vez ou dados fora da forma
 * desistem já; o resto espera e tenta de novo (até 5 vezes, no banco).
 *
 * Nada de dado pessoal sai daqui: o resultado tem só números, e o registro de falha leva só o código (nunca o
 * destinatário, a resposta do servidor de e-mail ou a mensagem do banco).
 */

export interface MensagemDeEmail {
  readonly para: string
  readonly assunto: string
  readonly texto: string
  readonly html: string
}

export const CODIGOS_DE_FALHA_DO_EMAIL = [
  /** o servidor recusou o usuário e a senha (ou eles faltam): configuração, não o e-mail */
  'smtp_autenticacao',
  /** conexão, DNS, TLS, tempo esgotado ou resposta fora do protocolo */
  'smtp_indisponivel',
  /** resposta 4xx (limite de envio, servidor ocupado): tentar mais tarde */
  'smtp_limite',
  /** o destinatário foi recusado de vez (5xx no RCPT TO) */
  'smtp_recusado',
  /** 5xx fora do destinatário (remetente, conteúdo) ou erro sem classificação */
  'smtp_falha',
  /** o e-mail da conta não tem a forma de um endereço (não vai ao servidor) */
  'destinatario_invalido',
  /** modelo desconhecido ou dados fora da forma (não vai ao servidor) */
  'dados_invalidos',
] as const
export type CodigoDeFalhaDoEmail = (typeof CODIGOS_DE_FALHA_DO_EMAIL)[number]

export interface FalhaDoTransporte {
  readonly codigo: CodigoDeFalhaDoEmail
  /** Tentar de novo não adianta: o item desiste. */
  readonly permanente: boolean
  /** O problema é do servidor ou da configuração: o resto do lote não é tentado agora. */
  readonly interromper: boolean
}

export type ResultadoDoTransporte = { readonly ok: true } | ({ readonly ok: false } & FalhaDoTransporte)

/** O que o job usa do transporte de e-mail (o SMTP de verdade ou um dublê). */
export interface TransporteDeEmail {
  enviar(mensagem: MensagemDeEmail): Promise<ResultadoDoTransporte>
  /** Fecha as conexões no fim do lote (o SMTP usa um pool). */
  fechar?(): void
}

export interface DependenciasDoEnvio {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
  /** `null` = SMTP não configurado: nada é reservado nem enviado. */
  readonly transporte: TransporteDeEmail | null
  /** Registro de falha sem dado pessoal (só o código). */
  readonly registrar?: (detalhe: string) => void
  /** Relógio em ms (testes). */
  readonly agora?: () => number
}

export interface ResultadoDoEnvio {
  readonly situacao: 'smtp_nao_configurado' | 'executado'
  readonly reservados: number
  readonly enviados: number
  /** Falhas passageiras: o item espera e tenta de novo. */
  readonly falhas: number
  /** Recusa permanente, dados fora da forma ou tentativas esgotadas. */
  readonly desistidos: number
  /** Não tentados (lote interrompido ou tempo esgotado): voltaram para a fila sem contar tentativa. */
  readonly devolvidos: number
  /** Marcações que o banco não aplicou (reserva vencida e refeita por outra execução). */
  readonly ignorados: number
  /** Marcações que não chegaram ao banco: o item volta quando a reserva vencer. */
  readonly nao_marcados: number
}

export const FUNCOES_SQL_DO_ENVIO = { reservar: 'email_saida_reservar', marcar: 'email_saida_marcar' } as const

/** E-mails por execução: o banco aceita até 100. */
export const LIMITE_MAXIMO_DO_ENVIO = 100
const LIMITE_PADRAO = 20
/**
 * Depois disto, nenhum e-mail novo é tentado na execução. A rota tem 60 s: a primeira conexão leva até ~35 s nos tempos
 * do transporte (`smtp.ts`) e cada envio até 20 s, então 20 s de corte deixam folga para o último envio e as marcações.
 */
export const TEMPO_MAXIMO_DO_LOTE_MS = 20_000

/**
 * Falhas que não são do e-mail, e sim da configuração ou do servidor SMTP inteiro (senha errada, servidor fora do ar):
 * o item volta para a fila sem gastar tentativa, para uma senha errada por horas não fazer as confirmações desistirem
 * em série. O limite do servidor (4xx) fica de fora: pode ser só daquele destinatário, e devolvê-lo sem custo travaria
 * a fila nele.
 */
const FALHAS_DA_CONFIGURACAO: ReadonlySet<string> = new Set(['smtp_autenticacao', 'smtp_indisponivel'])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Um endereço só, sem nome, espaço, vírgula, aspas nem < >: nada que o analisador de endereços interprete. */
const ENDERECO =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

const RESERVA = z.object({
  reserva: z.string().regex(UUID).nullable(),
  itens: z
    .array(
      z.object({ id: z.int().positive(), modelo: z.string().max(40), dados: z.unknown(), email: z.string().max(320) }),
    )
    .max(LIMITE_MAXIMO_DO_ENVIO),
})
const MARCADO = z.object({
  enviados: z.int().min(0),
  falhas: z.int().min(0),
  desistidos: z.int().min(0),
  devolvidos: z.int().min(0),
  ignorados: z.int().min(0),
})

type Marca =
  | { readonly id: number; readonly resultado: 'enviado' | 'devolvido' }
  | { readonly id: number; readonly resultado: 'falha' | 'permanente'; readonly erro: CodigoDeFalhaDoEmail }

const VAZIO = { reservados: 0, enviados: 0, falhas: 0, desistidos: 0, devolvidos: 0, ignorados: 0, nao_marcados: 0 }

function ehObjeto(valor: unknown): valor is Readonly<Record<string, unknown>> {
  return typeof valor === 'object' && valor !== null
}

const INDISPONIVEL = new Set([
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'EDNS',
  'ETLS',
  'EREQUIRETLS',
  'EPROTOCOL',
  'EPROXY',
  'ECONFIG',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
])

/**
 * Classifica o erro do SMTP só pelas propriedades (`code`, `responseCode`, `command`, `rejected`), nunca pela
 * mensagem ou pela resposta do servidor (que podem trazer o destinatário). Desistir de vez só quando o destinatário foi
 * recusado: um 5xx no remetente ou no conteúdo é da configuração e valeria para todos os e-mails da fila.
 */
export function classificarFalhaSmtp(erro: unknown): FalhaDoTransporte {
  if (!ehObjeto(erro)) return { codigo: 'smtp_falha', permanente: false, interromper: false }
  const codigo = typeof erro.code === 'string' ? erro.code : ''
  const resposta = typeof erro.responseCode === 'number' ? erro.responseCode : 0
  const comando = typeof erro.command === 'string' ? erro.command.toUpperCase() : ''
  if (codigo === 'EAUTH' || codigo === 'ENOAUTH' || codigo === 'EOAUTH2') {
    return { codigo: 'smtp_autenticacao', permanente: false, interromper: true }
  }
  if (resposta >= 400 && resposta < 500) return { codigo: 'smtp_limite', permanente: false, interromper: true }
  const recusouDestinatario =
    (resposta >= 500 && resposta < 600 && resposta !== 503 && comando.startsWith('RCPT')) ||
    (codigo === 'EENVELOPE' && Array.isArray(erro.rejected) && erro.rejected.length > 0)
  if (recusouDestinatario) return { codigo: 'smtp_recusado', permanente: true, interromper: false }
  if (INDISPONIVEL.has(codigo)) return { codigo: 'smtp_indisponivel', permanente: false, interromper: true }
  if (resposta >= 500) return { codigo: 'smtp_falha', permanente: false, interromper: true }
  return { codigo: 'smtp_falha', permanente: false, interromper: false }
}

/** Um lote da fila. Lança só se a reserva falhar (com o SQLSTATE); falhas de envio e de marcação viram contagens. */
export async function enviarEmailsPendentes(
  deps: DependenciasDoEnvio,
  opcoes: { readonly limite?: number },
): Promise<ResultadoDoEnvio> {
  const transporte = deps.transporte
  if (transporte === null) return { situacao: 'smtp_nao_configurado', ...VAZIO }
  const registrar = deps.registrar ?? (() => undefined)
  const agora = deps.agora ?? Date.now
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? LIMITE_PADRAO), 1), LIMITE_MAXIMO_DO_ENVIO)

  const r = await deps.rpc(FUNCOES_SQL_DO_ENVIO.reservar, { p_limite: limite })
  // Só o SQLSTATE: a mensagem do banco pode trazer dado da linha.
  if (r.error !== null) throw new Error(`${FUNCOES_SQL_DO_ENVIO.reservar}: sqlstate ${r.error.code ?? '?'}`)
  const lote = RESERVA.parse(r.data)
  const reserva = lote.reserva
  if (reserva === null || lote.itens.length === 0) return { situacao: 'executado', ...VAZIO }

  const contagem = { ...VAZIO, reservados: lote.itens.length }
  const marcar = async (marcas: readonly Marca[]): Promise<boolean> => {
    if (marcas.length === 0) return true
    const m = await deps.rpc(FUNCOES_SQL_DO_ENVIO.marcar, { p_reserva: reserva, p_itens: marcas })
    const lido = m.error === null ? MARCADO.safeParse(m.data) : null
    if (lido?.success !== true) {
      contagem.nao_marcados += marcas.length
      registrar(`${FUNCOES_SQL_DO_ENVIO.marcar}: sqlstate ${m.error?.code ?? 'resposta'}`)
      return false
    }
    contagem.enviados += lido.data.enviados
    contagem.falhas += lido.data.falhas
    contagem.desistidos += lido.data.desistidos
    contagem.devolvidos += lido.data.devolvidos
    contagem.ignorados += lido.data.ignorados
    return true
  }

  const inicio = agora()
  const naoTentados: Marca[] = []
  let interrompido = false
  try {
    for (const item of lote.itens) {
      if (interrompido || agora() - inicio > TEMPO_MAXIMO_DO_LOTE_MS) {
        naoTentados.push({ id: item.id, resultado: 'devolvido' })
        continue
      }
      let marca: Marca
      const conteudo = conteudoDoEmail(item.modelo, item.dados)
      if (conteudo === null) {
        marca = { id: item.id, resultado: 'permanente', erro: 'dados_invalidos' }
      } else if (!ENDERECO.test(item.email) || item.email.length > 254) {
        marca = { id: item.id, resultado: 'permanente', erro: 'destinatario_invalido' }
      } else {
        let enviado: ResultadoDoTransporte
        try {
          enviado = await transporte.enviar({ para: item.email, ...conteudo })
        } catch {
          enviado = { ok: false, codigo: 'smtp_falha', permanente: false, interromper: false }
        }
        if (enviado.ok) {
          marca = { id: item.id, resultado: 'enviado' }
        } else if (enviado.interromper && FALHAS_DA_CONFIGURACAO.has(enviado.codigo)) {
          marca = { id: item.id, resultado: 'devolvido' }
          registrar(`email.${enviado.codigo}`)
          interrompido = true
        } else {
          marca = { id: item.id, resultado: enviado.permanente ? 'permanente' : 'falha', erro: enviado.codigo }
          if (enviado.interromper) interrompido = true
        }
      }
      if (marca.resultado === 'falha' || marca.resultado === 'permanente') registrar(`email.${marca.erro}`)
      // Marcado na hora; sem o banco, para de enviar (o que saiu sem marca sairia de novo).
      if (!(await marcar([marca]))) interrompido = true
    }
  } finally {
    transporte.fechar?.()
  }
  await marcar(naoTentados)
  return { situacao: 'executado', ...contagem }
}
