/**
 * Transporte de e-mail **falso**, só de desenvolvimento (resgate_confirmado): nada sai da máquina. Guarda em memória o
 * que seria enviado e devolve só o que pode ser impresso (destinatário mascarado, assunto e protocolos), para o
 * `pnpm cli job emails --enviar-fake` e os testes. O e-mail de verdade só sai pelo SMTP do servidor do site, na
 * produção (`@baly/core/email/smtp`).
 */
import { mascararEmail } from '@baly/core/cripto'
import type { MensagemDeEmail, ResultadoDoTransporte, TransporteDeEmail } from '@baly/core/email'

export interface EmailFalsoImprimivel {
  readonly para: string
  readonly assunto: string
  readonly protocolos: readonly string[]
}

export interface TransporteFalso extends TransporteDeEmail {
  /** O que "saiu", só com o que pode ser impresso. */
  readonly enviados: () => readonly EmailFalsoImprimivel[]
}

/** `respostas`: o resultado de cada envio, em ordem (para os testes); sem elas, todo envio é aceito. */
export function criarTransporteFalso(respostas: ResultadoDoTransporte[] = []): TransporteFalso {
  const enviados: EmailFalsoImprimivel[] = []
  return {
    enviar(mensagem: MensagemDeEmail): Promise<ResultadoDoTransporte> {
      enviados.push({
        para: mascararEmail(mensagem.para),
        assunto: mensagem.assunto,
        // Brinde (resgate_confirmado e, na S-12, brinde_nao_entregue) ou pedido LGPD (S-10: liberado e respondido).
        protocolos: mensagem.texto.match(/BALY-2026-\d{6,12}|LGPD-\d{6,12}/g) ?? [],
      })
      return Promise.resolve(respostas.shift() ?? { ok: true })
    },
    enviados: () => [...enviados],
  }
}
