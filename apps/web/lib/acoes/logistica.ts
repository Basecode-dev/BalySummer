'use server'

import { revalidatePath } from 'next/cache'
import { logistica } from '@baly/core/resgate'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, opcional, texto } from '@/lib/equipe/formulario'

/**
 * Ações da logística (L3 a L5): conferir, avançar e cancelar. Entrada campo a campo (id, rastreio, motivo); o status
 * de destino é decidido pelo banco, nunca pela tela. Depois de cada passo, a lista e o detalhe são lidos de novo.
 */

function releitura(): void {
  revalidatePath('/admin/resgates', 'layout')
}

/** L3: `solicitado` → `aprovado`, depois de ver os cupons aprovados (L2). */
export async function conferir(id: unknown) {
  const r = await (await equipe()).chamar(logistica.conferir, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** L4: o próximo passo (Separado → Enviado com rastreio → Entregue). */
export async function avancar(id: unknown, form: FormData) {
  const rastreio = opcional(form, 'rastreio')
  const r = await (
    await equipe()
  ).chamar(logistica.avancar, { id: comoInteiro(id), ...(rastreio === undefined ? {} : { rastreio }) })
  if (r.ok) releitura()
  return limpar(r)
}

/** L5: cancelar com motivo de 10 a 200 caracteres (fica no resgate, fora da auditoria). */
export async function cancelar(id: unknown, form: FormData) {
  const r = await (await equipe()).chamar(logistica.cancelar, { id: comoInteiro(id), motivo: texto(form, 'motivo') })
  if (r.ok) releitura()
  return limpar(r)
}
