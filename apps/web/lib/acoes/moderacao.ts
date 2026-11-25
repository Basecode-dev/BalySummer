'use server'

import { equipe, limpar, nucleo } from '@/lib/servicos'
import { comoInteiro, comoTexto, texto } from '@/lib/equipe/formulario'

/**
 * Ações da moderação (M2, M3, M5, M9 a M12, M16), todas do papel auditor (o banco confere `aal2`, TOTP recente e as
 * 8 h). Entrada campo a campo: do cliente vêm só id ou protocolo do cupom, motivo do "abrir", sinal do filtro, decisão,
 * motivo de reprovação, itens corrigidos, resultado da página e `foto_id`; nunca ator, pontos, status, risco ou URL.
 */

/**
 * M2: o próximo da fila (sorteio entre os 10 primeiros), com filtro opcional por sinal; com `maisAntigo` (P-324), o
 * mais antigo da fila (filtrada).
 */
export async function proximo(sinal: unknown, maisAntigo: unknown = false) {
  const filtro = comoTexto(sinal)
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.proximo, {
    ...(filtro === '' ? {} : { sinal: filtro }),
    ...(maisAntigo === true ? { mais_antigo: true } : {}),
  })
  return limpar(r)
}

/** M3: abrir por protocolo, com motivo de 10 a 200 caracteres (fica fora da auditoria). */
export async function abrir(form: FormData) {
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.abrir, {
    protocolo: texto(form, 'protocolo').trim().toUpperCase(),
    motivo: texto(form, 'motivo'),
  })
  return limpar(r)
}

/** M5: a URL de 60 s da foto, pedida a cada exibição (registrada em `photo_views`). Vai só para o `src` do `<img>`. */
export async function verFoto(id: unknown, fotoId: unknown) {
  const r = await (await equipe()).chamar(nucleo().moderacao.foto, { id: comoInteiro(id), foto_id: comoTexto(fotoId) })
  return limpar(r)
}

/** M16: a ficha do participante, só no clique (cada abertura vai para a auditoria). */
export async function ficha(protocolo: unknown, cursor: unknown) {
  const depois = comoTexto(cursor)
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.ficha, {
    protocolo: comoTexto(protocolo),
    ...(depois === '' ? {} : { cursor: depois }),
  })
  return limpar(r)
}

function campo(origem: unknown, nome: string): unknown {
  if (typeof origem !== 'object' || origem === null || !Object.hasOwn(origem, nome)) return undefined
  return (origem as Record<string, unknown>)[nome]
}

/** Itens da correção: só `sku` e `qtd_aprovada` de cada um (até 60; o serviço aceita até 50). */
function lerItens(valor: unknown): { sku: string; qtd_aprovada: unknown }[] | string {
  if (!Array.isArray(valor)) return ''
  return valor.slice(0, 60).map((item: unknown) => ({
    sku: comoTexto(campo(item, 'sku')),
    qtd_aprovada: comoInteiro(campo(item, 'qtd_aprovada')),
  }))
}

/**
 * M9 a M12: uma decisão por vez. Cada decisão leva só os campos dela (o `pagina` que acompanha vem conferido pelo Zod
 * do serviço: `confere` com aprovar ou corrigir, `diverge` com reprovar, `nao_consegui` com liberar).
 */
export async function decidir(pedido: unknown) {
  const id = comoInteiro(campo(pedido, 'id'))
  const decisao = comoTexto(campo(pedido, 'decisao'))
  const pagina = comoTexto(campo(pedido, 'pagina'))
  const comPagina = pagina === '' ? {} : { pagina }
  let entrada: Record<string, unknown>
  if (decisao === 'corrigir') entrada = { id, decisao, itens: lerItens(campo(pedido, 'itens')), ...comPagina }
  else if (decisao === 'reprovar')
    entrada = { id, decisao, motivo_id: comoInteiro(campo(pedido, 'motivo_id')), ...comPagina }
  else entrada = { id, decisao, ...comPagina }
  const r = await (await equipe()).chamar(nucleo().moderacao.decidir, entrada)
  return limpar(r)
}

/**
 * S-14: "Devolver para correção" do cupom reservado (auditor e gestão), com um motivo da lista. O banco confere a
 * reserva, a foto vista, o conflito de interesse e a devolução única.
 */
export async function devolver(id: unknown, motivo: unknown) {
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.devolver, {
    id: comoInteiro(id),
    motivo: comoTexto(motivo),
  })
  return limpar(r)
}

/** S-14: só a gestão devolve um cupom já recusado, pelo protocolo, com o motivo da lista e uma justificativa. */
export async function devolverRecusado(form: FormData) {
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.devolverRecusado, {
    protocolo: texto(form, 'protocolo').trim().toUpperCase(),
    motivo: texto(form, 'motivo'),
    justificativa: texto(form, 'justificativa'),
  })
  return limpar(r)
}
