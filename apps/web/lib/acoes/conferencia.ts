'use server'

import { revalidatePath } from 'next/cache'
import { conferencia } from '@baly/core/resgate'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, texto } from '@/lib/equipe/formulario'

/**
 * Ações da conferência dos pedidos de resgate (auditoria_resgates, 10/11; auditor, gestão e, desde a S-20, logística):
 * confirmar (vai para a logística), devolver com o texto do que corrigir (10 a 400) e cancelar com motivo (10 a 200).
 * S-21: confirmar e devolver valem para o grupo (os brindes da pessoa no mesmo endereço); cancelar, um a um. Entrada
 * campo a campo; o estado de destino é decidido pelo banco. Como em Entregas, só a **lista** é revalidada: o pedido é
 * leitura auditada (endereço e celular) e não deve ser relido além do necessário.
 */
function releitura(): void {
  revalidatePath('/admin/conferencia')
}

/** S-21: a lista de ids que a tela manda (cada um como inteiro; o serviço confere o resto). */
function comoIds(ids: unknown): unknown {
  return Array.isArray(ids) ? ids.map(comoInteiro) : ids
}

export async function confirmarGrupo(ids: unknown) {
  const r = await (await equipe()).chamar(conferencia.confirmarTodos, { ids: comoIds(ids) })
  if (r.ok) releitura()
  return limpar(r)
}

export async function devolverGrupo(ids: unknown, form: FormData) {
  const r = await (await equipe()).chamar(conferencia.devolverTodos, { ids: comoIds(ids), texto: texto(form, 'texto') })
  if (r.ok) releitura()
  return limpar(r)
}

export async function cancelarPedido(id: unknown, form: FormData) {
  const r = await (await equipe()).chamar(conferencia.cancelar, { id: comoInteiro(id), motivo: texto(form, 'motivo') })
  if (r.ok) releitura()
  return limpar(r)
}
