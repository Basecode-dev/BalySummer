'use server'

import { revalidatePath } from 'next/cache'
import { avisos } from '@baly/core/conta'
import { inteiro, texto } from '@/lib/cupom/entrada'
import { limpar, participante } from '@/lib/servicos'

/**
 * Sino (A2, A3). A lista pagina em até 50 (contrato §1.2, P-049); marcar como lidas vai **só até o maior id que a
 * pessoa viu** (o que chegou depois continua não lido).
 */

const LIMITE_DO_SINO = 20

export async function listarAvisosAcao(cursor?: unknown) {
  const c = texto(cursor, 64)
  const entrada = c === '' ? { limite: LIMITE_DO_SINO } : { cursor: c, limite: LIMITE_DO_SINO }
  return limpar(await (await participante()).chamar(avisos.listar, entrada))
}

export async function marcarLidasAcao(ateId: unknown) {
  const id = inteiro(ateId)
  // Sem id válido, nada é marcado (sem `ate_id` o banco marcaria todos).
  if (id === null || id < 1) return limpar({ ok: true as const, dados: { marcadas: 0 } })
  const r = await (await participante()).chamar(avisos.marcarLidas, { ate_id: id })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}
