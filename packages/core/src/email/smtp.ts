import { createTransport } from 'nodemailer'
import type { ConfigSmtp } from '../config/env.ts'
import { classificarFalhaSmtp } from './envio.ts'
import type { MensagemDeEmail, ResultadoDoTransporte, TransporteDeEmail } from './envio.ts'

/**
 * O transporte de verdade do `job enviar-emails`: o SMTP escolhido em `SMTP_PROVEDOR` (09/11: o Google Workspace da
 * Baly, principal, ou a Resend, reserva), porta 587, STARTTLS obrigatório e certificado conferido, com a conta e a
 * senha do serviço escolhido (as mesmas do SMTP do Auth). Separado de `@baly/core/email` (`@baly/core/email/smtp`) para que só o servidor do site carregue o
 * nodemailer; a CLI e os testes usam dublês e nunca enviam e-mail de verdade.
 *
 * Endurecido: um pool de uma conexão por execução (fechado no fim do lote), tempos curtos (a rota do cron tem 60 s),
 * sem log do nodemailer (que imprimiria destinatário e conversa SMTP), sem leitura de arquivo nem de URL no conteúdo e
 * o destinatário como objeto (o endereço não passa pelo analisador de cabeçalho). A falha volta só com o código
 * (`classificarFalhaSmtp`), nunca com a mensagem do servidor.
 */
export function criarTransporteSmtp(config: ConfigSmtp): TransporteDeEmail {
  const smtp = createTransport({
    pool: true,
    maxConnections: 1,
    maxMessages: 100,
    host: config.host,
    port: config.porta,
    secure: false,
    requireTLS: true,
    auth: { user: config.usuario, pass: config.senha },
    tls: { minVersion: 'TLSv1.2', servername: config.host },
    // Primeira conexão em até ~35 s (5 + 5 + 5 + 20) e cada envio em até 20 s: cabe no corte do lote e nos 60 s da rota.
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 20_000,
    dnsTimeout: 5_000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  return {
    async enviar(mensagem: MensagemDeEmail): Promise<ResultadoDoTransporte> {
      try {
        await smtp.sendMail({
          from: { name: config.remetenteNome, address: config.remetente },
          to: { name: '', address: mensagem.para },
          subject: mensagem.assunto,
          text: mensagem.texto,
          html: mensagem.html,
        })
        return { ok: true }
      } catch (erro) {
        return { ok: false, ...classificarFalhaSmtp(erro) }
      }
    },
    fechar() {
      smtp.close()
    },
  }
}
