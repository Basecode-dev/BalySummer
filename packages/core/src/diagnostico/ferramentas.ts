import type { Verificacao } from './tipos.ts'

/** Versões travadas até o fim da campanha (BRIEFING D21, D24). */
const NODE_MAJOR = 24
const PNPM_MAJOR = 11

function major(versao: string): number {
  return Number.parseInt(versao.replace(/^v/, '').split('.')[0] ?? '', 10)
}

export function verificarNode(versao: string): Verificacao {
  const base = { id: 'node', grupo: 'Ferramentas', titulo: `Node.js ${versao.replace(/^v/, '')}` } as const
  if (major(versao) === NODE_MAJOR) return { ...base, estado: 'ok' }
  return { ...base, estado: 'falha', detalhe: `o projeto usa a linha ${String(NODE_MAJOR)}.x` }
}

/** Lê a versão do pnpm do `npm_config_user_agent`, que o pnpm define ao rodar um script (`pnpm/11.28.2 npm/? …`). */
export function verificarPnpm(userAgent: string | undefined): Verificacao {
  const versao = /(?:^|\s)pnpm\/(\S+)/.exec(userAgent ?? '')?.[1]
  if (versao === undefined) {
    return {
      id: 'pnpm',
      grupo: 'Ferramentas',
      titulo: 'pnpm',
      estado: 'falha',
      detalhe: 'não identificado: rode o comando como `pnpm cli diagnostico`',
    }
  }
  const base = { id: 'pnpm', grupo: 'Ferramentas', titulo: `pnpm ${versao}` } as const
  if (major(versao) === PNPM_MAJOR) return { ...base, estado: 'ok' }
  return { ...base, estado: 'falha', detalhe: `o projeto usa a linha ${String(PNPM_MAJOR)}.x` }
}
