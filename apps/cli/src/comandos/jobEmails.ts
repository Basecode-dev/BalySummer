/**
 * `pnpm cli job emails` (resgate_confirmado): a fila de saída dos e-mails (`private.email_saida`): o do resgate
 * confirmado (só o que já estava na fila: a S-12 tirou a confirmação), os do atendimento LGPD e, desde a S-12, o do
 * brinde não entregue (regulamento 9.11).
 *
 * - sem opção: o resumo da fila (`email_saida_resumo`), só contagens e códigos de erro; nenhum destinatário;
 * - `--enviar-fake [--limite <n>]`: roda o mesmo job do cron da produção contra um transporte **falso** (nada sai da
 *   máquina) e marca os itens como enviados no banco. Só no projeto de desenvolvimento ou na pilha local (recusa
 *   qualquer outro: na produção, marcar como enviado sem enviar perderia o e-mail). Imprime as contagens e, de cada
 *   e-mail "enviado", o destinatário mascarado, o assunto e os protocolos.
 *
 * Na produção, quem esvazia a fila é o Vercel Cron (`apps/web/app/api/cron/enviar-emails`), com o SMTP do Google.
 */
import { parseArgs } from 'node:util'
import { carregarEnvApi } from '@baly/core/config'
import { criarDbAdmin } from '@baly/core/db'
import { enviarEmailsPendentes, LIMITE_MAXIMO_DO_ENVIO, resumoDaFila } from '@baly/core/email'
import type { ResultadoDoEnvio, ResumoDaFila } from '@baly/core/email'
import { ok } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { exigirAmbienteDeDesenvolvimento } from '../dev/ambiente.ts'
import { criarTransporteFalso } from '../dev/emailFake.ts'
import type { EmailFalsoImprimivel } from '../dev/emailFake.ts'
import { ErroDeUso, escreverErro } from '../saida.ts'
import { imprimirResultado } from './contaCli.ts'

export function textoDoResumo(d: ResumoDaFila): string {
  const erros = Object.entries(d.por_erro)
    .map(([codigo, n]) => `${codigo} ${String(n)}`)
    .join(' · ')
  return [
    `Fila de e-mails: ${String(d.pendentes)} pendentes · ${String(d.em_envio)} em envio · ${String(d.enviados)} enviados · ${String(d.desistidos)} desistidos.`,
    d.pendentes + d.em_envio === 0 ? '' : `O pendente mais antigo tem ${String(d.pendente_mais_antigo_min)} min.`,
    erros === '' ? '' : `Códigos de erro: ${erros}.`,
  ]
    .filter((linha) => linha !== '')
    .join('\n')
}

export function textoDoEnvioFalso(d: ResultadoDoEnvio & { readonly emails: readonly EmailFalsoImprimivel[] }): string {
  return [
    `Envio falso (nada saiu da máquina): ${String(d.reservados)} reservados · ${String(d.enviados)} marcados como enviados · ${String(d.falhas)} falhas · ${String(d.desistidos)} desistidos · ${String(d.devolvidos)} devolvidos.`,
    ...d.emails.map((e) => `  ${e.para} · ${e.assunto} · ${e.protocolos.join(', ')}`),
  ].join('\n')
}

export const emailsComando: Comando = {
  uso: 'job emails [--enviar-fake [--limite <n>]]',
  resumo: 'Fila dos e-mails do resgate (só contagens); --enviar-fake roda o job com transporte falso (só no dev)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        json: { type: 'boolean', default: false },
        'enviar-fake': { type: 'boolean', default: false },
        limite: { type: 'string' },
      },
    })
    const env = carregarEnvApi(process.env)
    const db = criarDbAdmin(env)
    const rpc = (funcao: string, a: Readonly<Record<string, unknown>>) => db.rpc(funcao, a)
    if (!values['enviar-fake']) {
      if (values.limite !== undefined) throw new ErroDeUso('--limite só vale com --enviar-fake.')
      return imprimirResultado(ok(await resumoDaFila(rpc)), values.json, textoDoResumo)
    }
    exigirAmbienteDeDesenvolvimento(env)
    const limite = values.limite === undefined ? 20 : Number(values.limite)
    if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_MAXIMO_DO_ENVIO) {
      throw new ErroDeUso(`--limite vai de 1 a ${String(LIMITE_MAXIMO_DO_ENVIO)}.`)
    }
    const transporte = criarTransporteFalso()
    const r = await enviarEmailsPendentes(
      {
        rpc,
        transporte,
        // Só códigos (nunca destinatário); aparece com BALY_DEPURAR=1.
        registrar: (detalhe) => {
          if (process.env.BALY_DEPURAR === '1') escreverErro(`[registro] job.emails · ${detalhe}`)
        },
      },
      { limite },
    )
    return imprimirResultado(ok({ ...r, emails: transporte.enviados() }), values.json, textoDoEnvioFalso)
  },
}
