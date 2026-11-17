import { responderAoCron } from '@/lib/servicos'

/**
 * Vercel Cron (resgate_confirmado; agenda em `vercel.json`, a cada 5 min): envia os e-mails que estão na fila
 * (`private.email_saida`; desde a S-12, o do brinde não entregue e os do atendimento LGPD), até 20 por execução, pelo SMTP escolhido (Google ou Resend). Sem SMTP
 * configurado, responde `situacao: smtp_nao_configurado` e a fila fica como está. Só com
 * `Authorization: Bearer <CRON_SECRET>`; responde só contagens. Fora do `proxy.ts` (matcher só `/app` e `/admin`).
 * Só `GET`: os outros métodos recebem 405 do Next.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export function GET(request: Request): Promise<Response> {
  return responderAoCron('enviar-emails', request.headers.get('authorization'))
}
