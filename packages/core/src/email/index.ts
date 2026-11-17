/**
 * E-mails da campanha que saem pelo nosso código (migração resgate_confirmado), de `@baly/core/email`: a fila de saída
 * no banco (`private.email_saida`, sem dado pessoal), o job que a esvazia com um transporte injetado e os modelos. O
 * transporte SMTP de verdade (nodemailer) fica à parte, em `@baly/core/email/smtp`, só para o servidor do site.
 */
export {
  classificarFalhaSmtp,
  CODIGOS_DE_FALHA_DO_EMAIL,
  enviarEmailsPendentes,
  FUNCOES_SQL_DO_ENVIO,
  LIMITE_MAXIMO_DO_ENVIO,
  TEMPO_MAXIMO_DO_LOTE_MS,
} from './envio.ts'
export type {
  CodigoDeFalhaDoEmail,
  DependenciasDoEnvio,
  FalhaDoTransporte,
  MensagemDeEmail,
  ResultadoDoEnvio,
  ResultadoDoTransporte,
  TransporteDeEmail,
} from './envio.ts'
export {
  ASSUNTO_DA_EXCLUSAO,
  ASSUNTO_DO_BRINDE_NAO_ENTREGUE,
  ASSUNTO_DO_LGPD_LIBERADO,
  ASSUNTO_DO_LGPD_RESPONDIDO,
  ASSUNTO_DO_RESGATE,
  CAMPANHA,
  conteudoDoEmail,
  emailDaExclusao,
  emailDoBrindeNaoEntregue,
  emailDoLgpdLiberado,
  emailDoLgpdRespondido,
  emailDoResgateConfirmado,
  escaparHtml,
  limparTexto,
  MODELOS_DE_EMAIL,
} from './modelos.ts'
export type { ConteudoDoEmail, ModeloDeEmail } from './modelos.ts'
export { resumoDaFila } from './fila.ts'
export type { ResumoDaFila } from './fila.ts'
