import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { EnvInvalidoError, lerConfigSmtp } from '@baly/core/config'
import { limparPendentes } from '@baly/core/conta'
import { limparFotos } from '@baly/core/cupom'
import { criarClienteAdmin, criarDbAdmin } from '@baly/core/db'
import { enviarEmailsPendentes } from '@baly/core/email'
import { criarTransporteSmtp } from '@baly/core/email/smtp'
import { nucleo, registrarFalha } from './nucleo.ts'

/**
 * Limpezas agendadas da produção (P-137): o Vercel Cron chama `GET /api/cron/<job>` com
 * `Authorization: Bearer <CRON_SECRET>` (agenda em `vercel.json`). São as únicas escritas por Route Handler do site,
 * e não têm usuário: quem autoriza é o segredo, conferido em tempo constante; sem segredo configurado (ou curto
 * demais), a rota responde 503 e não roda nada (falha fechado). Nada da requisição além do cabeçalho é lido.
 *
 * - `limpar-fotos`: apaga do Storage os originais e as fotos órfãs que o banco lista (`storage_cleanup_candidates`:
 *   originais 3 h depois da emissão, órfãs 25 h depois) e marca o que saiu. Mesmo serviço do `pnpm cli job
 *   limpar-fotos`.
 * - `limpar-pendentes`: apaga do Auth os cadastros não confirmados há mais de 24 h (`signup_pending_expired`). Mesmo
 *   serviço do `pnpm cli job limpar-pendentes`.
 * - `enviar-emails` (resgate_confirmado): esvazia a fila de e-mails (`private.email_saida`: desde a S-12, o do brinde
 *   não entregue do regulamento 9.11 e os do atendimento LGPD; os de confirmação do resgate que ficaram de antes)
 *   pelo SMTP escolhido em `SMTP_PROVEDOR` (09/11: Google ou Resend; as mesmas variáveis do SMTP do Auth). Sem
 *   nenhuma (dev), responde `situacao: smtp_nao_configurado` e não mexe na fila; com alguma faltando ou
 *   fora do formato, falha (500) e registra só os nomes. Até 20 por execução, a cada 5 min (no máximo ~5.800 por dia,
 *   que contam no limite do serviço escolhido junto com os códigos do Auth: P-214).
 *
 * A resposta tem só contagens (nunca caminho, bucket, e-mail ou id); a falha vai para o `registrarFalha`, sem dado
 * pessoal. Rodar duas vezes sobre a mesma lista não faz mal: arquivo ou usuário que já saiu conta como apagado.
 */

/** O segredo do cron precisa ter pelo menos 32 caracteres (um `openssl rand -hex 32` tem 64). */
export const TAMANHO_MINIMO_DO_SEGREDO_DO_CRON = 32

/** Itens por execução. Cada execução cabe com folga no `maxDuration` da rota (60 s). */
export const LIMITE_DO_CRON = { 'limpar-fotos': 1000, 'limpar-pendentes': 100, 'enviar-emails': 20 } as const

export type JobDoCron = keyof typeof LIMITE_DO_CRON

export type AutorizacaoDoCron = 'ok' | 'sem_segredo' | 'negado'

const resumo = (valor: string): Buffer => createHash('sha256').update(valor, 'utf8').digest()

/**
 * Confere `Authorization: Bearer <segredo>`. Os dois lados viram SHA-256 antes do `timingSafeEqual`: o tempo não
 * depende de onde o texto diverge nem do tamanho do segredo.
 */
export function autorizarCron(cabecalho: string | null, segredo: string | undefined): AutorizacaoDoCron {
  if (segredo === undefined || segredo.length < TAMANHO_MINIMO_DO_SEGREDO_DO_CRON) return 'sem_segredo'
  const confere = timingSafeEqual(resumo(cabecalho ?? ''), resumo(`Bearer ${segredo}`))
  return confere && cabecalho !== null ? 'ok' : 'negado'
}

/** Só números; o `enviar-emails` diz também a situação (`smtp_nao_configurado` ou `executado`), de uma lista fechada. */
type Contagens = Readonly<Record<string, number | 'smtp_nao_configurado' | 'executado'>>

class FalhaDoJob extends Error {
  override readonly name = 'FalhaDoJob'
}

const registrar = (job: JobDoCron) => (detalhe: string) => {
  registrarFalha({ servico: `cron.${job}`, etapa: 'execucao', detalhe })
}

/** Cada job monta as próprias dependências com a chave secreta (uma vez por execução) e devolve só números. */
const JOBS: Readonly<Record<JobDoCron, () => Promise<Contagens>>> = {
  'limpar-fotos': async () => {
    const db = criarDbAdmin(nucleo().env)
    const r = await limparFotos(
      { rpc: (funcao, args) => db.rpc(funcao, args), storage: db.storage, registrar: registrar('limpar-fotos') },
      { limite: LIMITE_DO_CRON['limpar-fotos'], ensaiar: false },
    )
    if (!r.ok) throw new FalhaDoJob(r.erro)
    const { encontrados, apagados, falhas, marcados, nao_marcados, ignorados } = r.dados
    return { encontrados, apagados, falhas, marcados, nao_marcados, ignorados }
  },
  'limpar-pendentes': async () => {
    const { env } = nucleo()
    const db = criarDbAdmin(env)
    const r = await limparPendentes(
      { rpc: (funcao, args) => db.rpc(funcao, args), admin: criarClienteAdmin(env).auth.admin },
      { limite: LIMITE_DO_CRON['limpar-pendentes'] },
    )
    return { encontrados: r.encontrados, apagados: r.apagados, poupados: r.poupados, falhas: r.falhas }
  },
  'enviar-emails': async () => {
    const smtp = lerConfigSmtp(process.env)
    if (smtp.estado === 'invalido') {
      registrar('enviar-emails')(`smtp_invalido ${smtp.variaveis.join(' ')}`)
      throw new EnvInvalidoError(smtp.variaveis)
    }
    const db = criarDbAdmin(nucleo().env)
    const r = await enviarEmailsPendentes(
      {
        rpc: (funcao, args) => db.rpc(funcao, args),
        transporte: smtp.estado === 'ok' ? criarTransporteSmtp(smtp.config) : null,
        registrar: registrar('enviar-emails'),
      },
      { limite: LIMITE_DO_CRON['enviar-emails'] },
    )
    const { situacao, reservados, enviados, falhas, desistidos, devolvidos, ignorados, nao_marcados } = r
    return { situacao, reservados, enviados, falhas, desistidos, devolvidos, ignorados, nao_marcados }
  },
}

const responder = (status: number, corpo: Readonly<Record<string, unknown>>) =>
  Response.json(corpo, { status, headers: { 'Cache-Control': 'no-store' } })

/** Só o nome da exceção e, se tiver a forma das mensagens do core (`função: sqlstate X`), a mensagem. */
function detalheDaFalha(erro: unknown): string {
  if (!(erro instanceof Error)) return 'desconhecido'
  const seguro = /^[a-z_]+(: sqlstate [A-Z0-9?]{1,8})?$/.test(erro.message) ? ` ${erro.message}` : ''
  return `${erro.name}${seguro}`
}

/** O corpo das rotas `app/api/cron/<job>/route.ts`: autoriza, roda o job e responde só contagens. */
export async function responderAoCron(job: JobDoCron, autorizacao: string | null): Promise<Response> {
  const conferida = autorizarCron(autorizacao, process.env.CRON_SECRET)
  if (conferida === 'sem_segredo') {
    registrarFalha({ servico: `cron.${job}`, etapa: 'sessao', detalhe: 'CRON_SECRET ausente ou curto' })
    return responder(503, { ok: false })
  }
  if (conferida === 'negado') return responder(401, { ok: false })
  try {
    return responder(200, { ok: true, job, ...(await JOBS[job]()) })
  } catch (erro) {
    registrarFalha({ servico: `cron.${job}`, etapa: 'execucao', detalhe: detalheDaFalha(erro) })
    return responder(500, { ok: false })
  }
}
