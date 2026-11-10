import { STATUS_DA_LOGISTICA } from '@baly/core/resgate/esquemas'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'

/**
 * Filtros da lista da logística (L1) a partir da URL: só status, protocolo e cursor (guia do front §6.0: nada de
 * dado pessoal na URL). Valor fora do formato é ignorado (o serviço também recusaria). Sem status na URL, a logística
 * abre já em `solicitado` (o que espera conferência); a gestão, em todos. `status=todos` tira o filtro.
 */
export interface FiltroDaLista {
  readonly status?: StatusDoResgate
  readonly protocolo?: string
  readonly cursor?: string
}

const PROTOCOLO = /^BALY-2026-\d{6,12}$/
const CURSOR = /^[A-Za-z0-9_.:=-]{1,128}$/

function um(valor: string | string[] | undefined): string | undefined {
  return typeof valor === 'string' ? valor.trim() : undefined
}

/** Só os estados da logística (resgate_confirmado: `disponivel` e o legado `aguardando_endereco` não são filtro dela). */
function ehStatus(valor: string | undefined): valor is StatusDoResgate {
  return valor !== undefined && (STATUS_DA_LOGISTICA as readonly string[]).includes(valor)
}

export function filtroDaLogistica(
  busca: Readonly<Record<string, string | string[] | undefined>>,
  ehLogistica: boolean,
): FiltroDaLista {
  const status = um(busca.status)
  const protocolo = um(busca.protocolo)?.toUpperCase()
  const cursor = um(busca.cursor)
  // auditoria_resgates: a fila da logística começa no que o auditor aprovou.
  const escolhido = ehStatus(status) ? status : status === undefined && ehLogistica ? 'aprovado' : undefined
  return {
    ...(escolhido === undefined ? {} : { status: escolhido }),
    ...(protocolo !== undefined && PROTOCOLO.test(protocolo) ? { protocolo } : {}),
    ...(cursor !== undefined && CURSOR.test(cursor) ? { cursor } : {}),
  }
}

/** A URL da próxima página da lista, com os mesmos filtros. */
export function urlDaLogistica(filtro: FiltroDaLista, cursor: string): `/admin/resgates?${string}` {
  const busca = new URLSearchParams()
  busca.set('status', filtro.status ?? 'todos')
  if (filtro.protocolo !== undefined) busca.set('protocolo', filtro.protocolo)
  busca.set('cursor', cursor)
  return `/admin/resgates?${busca.toString()}`
}

/** O próximo passo da logística a partir do status (L3, L4). `null` nos finais e no brinde que espera o endereço. */
export function proximoPasso(status: StatusDoResgate): 'separado' | 'enviado' | 'entregue' | null {
  switch (status) {
    case 'aprovado':
      return 'separado'
    case 'separado':
      return 'enviado'
    case 'enviado':
      return 'entregue'
    default:
      return null
  }
}

/** L5: cancelável de `aguardando_endereco` (S-09), `aprovado` ou `separado` (o `solicitado` é do auditor). */
export function cancelavel(status: StatusDoResgate): boolean {
  return status === 'aguardando_endereco' || status === 'aprovado' || status === 'separado'
}
