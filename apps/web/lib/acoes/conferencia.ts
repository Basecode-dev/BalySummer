'use server'

import { revalidatePath } from 'next/cache'
import { conferencia } from '@baly/core/resgate'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, texto } from '@/lib/equipe/formulario'

/**
 * Ações da conferência dos pedidos de resgate (auditoria_resgates, 10/11; auditor ou gestão): confirmar (vai para a
 * logística), devolver com o texto do que corrigir (10 a 400) e cancelar com motivo (10 a 200). Entrada campo a campo;
 * o estado de destino é decidido pelo banco. Como em Entregas, só a **lista** é revalidada: o pedido é leitura
 * auditada (endereço e celular) e não deve ser relido além do necessário.
 */
function releitura(): void {
  revalidatePath('/admin/conferencia')
}

export async function confirmarPedido(id: unknown) {
  const r = await (await equipe()).chamar(conferencia.confirmar, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

export async function devolverPedido(id: unknown, form: FormData) {
  const r = await (await equipe()).chamar(conferencia.devolver, { id: comoInteiro(id), texto: texto(form, 'texto') })
  if (r.ok) releitura()
  return limpar(r)
}

export async function cancelarPedido(id: unknown, form: FormData) {
  const r = await (await equipe()).chamar(conferencia.cancelar, { id: comoInteiro(id), motivo: texto(form, 'motivo') })
  if (r.ok) releitura()
  return limpar(r)
}
