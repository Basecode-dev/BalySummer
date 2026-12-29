'use server'

import { revalidatePath } from 'next/cache'
import { logistica } from '@baly/core/resgate'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, opcional, texto } from '@/lib/equipe/formulario'

/**
 * Ações da logística (L4 e L5; a conferência é do auditor desde a auditoria_resgates): avançar e cancelar e, desde a
 * S-12 (regulamento vs3), os dois desfechos do pedido enviado: "não entregue" (9.11) e "reenviar" (9.9). Entrada campo
 * a campo (id, rastreio, motivo); o status de destino é decidido pelo banco, nunca pela tela.
 *
 * Depois de um passo que deu certo, **só a lista** é revalidada (`/admin/resgates`, tipo página; nunca `'layout'`, que
 * pegaria também `/admin/resgates/[id]`). O Next 16 devolve, na resposta da própria ação, a página de onde ela veio
 * (o detalhe) relida uma vez, sempre que há revalidação: é o único render do detalhe por passo, e cada um chama
 * `logistica ver` (auditado, `endereco_visto`, teto de 600 por hora). Por isso a tela não chama `router.refresh()`.
 */

function releitura(): void {
  revalidatePath('/admin/resgates')
}

/** L4: o próximo passo (Separado → Enviado com rastreio → Entregue). */
export async function avancar(id: unknown, form: FormData) {
  const rastreio = opcional(form, 'rastreio')
  // S-16: com o código, o link da página de rastreio (o banco exige os dois para enviar à casa do participante).
  const link = opcional(form, 'rastreio_url')
  // S-13: na separação de um ioiô, o modelo escolhido.
  const modelo = opcional(form, 'modelo_id')
  const r = await (
    await equipe()
  ).chamar(logistica.avancar, {
    id: comoInteiro(id),
    ...(rastreio === undefined ? {} : { rastreio }),
    ...(link === undefined ? {} : { rastreio_url: link }),
    ...(modelo === undefined ? {} : { modelo_id: comoInteiro(modelo) }),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/**
 * S-22: o próximo passo do envio inteiro (os ids e a situação vêm da tela; o banco confere dono, situação, entrega e
 * endereço). Na separação, o modelo de cada ioiô vem do campo `modelo-<id>`; no envio, um código e um link.
 */
export async function avancarEnvio(ids: unknown, para: unknown, form: FormData) {
  const lista = Array.isArray(ids) ? ids.map(comoInteiro) : ids
  const rastreio = opcional(form, 'rastreio')
  const link = opcional(form, 'rastreio_url')
  const modelos: Record<string, unknown> = {}
  if (Array.isArray(ids)) {
    for (const id of ids) {
      const chave = typeof id === 'number' || typeof id === 'string' ? String(id) : ''
      const modelo = chave === '' ? undefined : opcional(form, `modelo-${chave}`)
      if (modelo !== undefined) modelos[chave] = comoInteiro(modelo)
    }
  }
  const r = await (
    await equipe()
  ).chamar(logistica.avancarEnvio, {
    ids: lista,
    para: typeof para === 'string' ? para : '',
    ...(rastreio === undefined ? {} : { rastreio }),
    ...(link === undefined ? {} : { rastreio_url: link }),
    ...(Object.keys(modelos).length === 0 ? {} : { modelos }),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** L5: cancelar com motivo de 10 a 200 caracteres (fica no resgate, fora da auditoria). */
export async function cancelar(id: unknown, form: FormData) {
  const r = await (await equipe()).chamar(logistica.cancelar, { id: comoInteiro(id), motivo: texto(form, 'motivo') })
  if (r.ok) releitura()
  return limpar(r)
}

/** S-12, regulamento 9.11: enviado → não entregue, depois das 3 tentativas, sem reenvio. Só o id. */
export async function naoEntregue(id: unknown) {
  const r = await (await equipe()).chamar(logistica.naoEntregue, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** S-12, regulamento 9.9: enviado (extraviado ou avariado) → separado, sem rastreio, para ser enviado de novo. Só o id. */
export async function reenviar(id: unknown) {
  const r = await (await equipe()).chamar(logistica.reenviar, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** S-16: corrigir o código e o link de rastreio do brinde enviado (o participante é avisado de novo). */
export async function corrigirRastreio(id: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(logistica.corrigirRastreio, {
    id: comoInteiro(id),
    rastreio: texto(form, 'rastreio'),
    rastreio_url: texto(form, 'rastreio_url'),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/**
 * S-19 e S-32: a planilha das entregas (CSV, só a logística). Da tela vem só a situação do filtro (sem ela, todas): o
 * banco escolhe as linhas, conta o limite (5 por hora) e alerta a gestão; o arquivo vai direto para o navegador, sem
 * link nem cópia no servidor.
 */
export async function baixarPlanilha(status: unknown) {
  return limpar(await (await equipe()).chamar(logistica.planilha, status === undefined ? {} : { status }))
}
