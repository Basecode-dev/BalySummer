import { responderAoCron } from '@/lib/servicos'

/**
 * Vercel Cron (P-137; agenda em `vercel.json`): apaga do Storage os originais vencidos e as fotos órfãs que o banco
 * lista. Só com `Authorization: Bearer <CRON_SECRET>`; responde só contagens. Fora do `proxy.ts` (matcher só `/app`
 * e `/admin`). Só `GET`: os outros métodos recebem 405 do Next.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export function GET(request: Request): Promise<Response> {
  return responderAoCron('limpar-fotos', request.headers.get('authorization'))
}
