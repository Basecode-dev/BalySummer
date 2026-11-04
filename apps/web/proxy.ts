import type { NextRequest } from 'next/server'
import { tratarBorda } from './lib/servicos/borda.ts'

/**
 * Só em `/app` e `/admin` (cada visita pública e cada arquivo estático ficam de fora). Renova a sessão, põe a CSP com
 * nonce e, por conveniência, manda o GET sem sessão para o login. **Não autoriza**: quem confere é o serviço.
 */
export function proxy(request: NextRequest) {
  return tratarBorda(request)
}

export const config = { matcher: ['/app/:path*', '/admin/:path*'] }
