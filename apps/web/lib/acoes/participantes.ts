'use server'

import { equipe, limpar, nucleo } from '@/lib/servicos'
import { campoDe, comoTexto, itensCorrigidos, itensDaCorrecao } from '@/lib/equipe/formulario'

/**
 * Ações da planilha de participantes (S-24): auditor, gestão e, desde a S-25, a logística (o banco confere `aal2`, TOTP
 * recente e as 8 h); a reavaliação, só a gestão (o núcleo e o banco conferem o papel). Entrada campo a campo: do
 * cliente vêm só o termo da busca, os cursores opacos, o id da pessoa, o protocolo, o `foto_id`, a decisão, os itens
 * corrigidos, o resultado da página e a justificativa; nunca ator, papel, pontos, status, URL ou caminho de foto. Desde
 * a S-26, a gestão também corrige os pontos do cupom aprovado (os itens como estão na foto e a justificativa).
 *
 * O termo da busca e o cursor (que carrega o nome) chegam só como argumentos da Server Action, no corpo do POST:
 * nunca na URL, em cache compartilhado ou no registro.
 */

/** A planilha: a busca pelo nome (de 3 a 60 caracteres; só quando há termo) e o cursor do "Carregar mais". */
export async function listarParticipantes(busca: unknown, cursor: unknown) {
  const termo = comoTexto(busca)
  const depois = comoTexto(cursor)
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.listar, {
    ...(termo.trim() === '' ? {} : { busca: termo }),
    ...(depois === '' ? {} : { cursor: depois }),
  })
  return limpar(r)
}

/** Os cupons da pessoa, do mais novo ("Carregar mais"; a primeira página, auditada, é a da tela). */
export async function verParticipante(id: unknown, cursor: unknown) {
  const depois = comoTexto(cursor)
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.ver, {
    id: comoTexto(id),
    ...(depois === '' ? {} : { cursor: depois }),
  })
  return limpar(r)
}

/** A URL de 60 s da foto do cupom da planilha, pedida a cada exibição (registrada em `photo_views`). Só para o `<img>`. */
export async function verFotoDaPlanilha(protocolo: unknown, fotoId: unknown) {
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.foto, { protocolo: comoTexto(protocolo), foto_id: comoTexto(fotoId) })
  return limpar(r)
}

/**
 * Só a gestão: o recusado vira aprovado (`aprovar`) ou corrigido só para menos (`corrigir`, com os itens), com a
 * página oficial quando o cupom exige e a justificativa (fica fora da auditoria). Pontos e crédito são do banco.
 */
export async function reavaliar(pedido: unknown) {
  const decisao = comoTexto(campoDe(pedido, 'decisao'))
  const pagina = comoTexto(campoDe(pedido, 'pagina'))
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.reavaliar, {
    protocolo: comoTexto(campoDe(pedido, 'protocolo')),
    decisao,
    ...(decisao === 'corrigir' ? { itens: itensCorrigidos(campoDe(pedido, 'itens')) } : {}),
    ...(pagina === '' ? {} : { pagina }),
    justificativa: comoTexto(campoDe(pedido, 'justificativa')),
  })
  return limpar(r)
}

/**
 * S-26, só a gestão: os pontos do cupom aprovado corrigidos pelos itens da foto (para mais ou para menos; sem itens, o
 * cupom é estornado), com a justificativa (fica fora da auditoria). Pontos, lançamento e brindes são do banco.
 */
export async function corrigirPontos(pedido: unknown) {
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.corrigir, {
    protocolo: comoTexto(campoDe(pedido, 'protocolo')),
    itens: itensDaCorrecao(campoDe(pedido, 'itens')),
    justificativa: comoTexto(campoDe(pedido, 'justificativa')),
  })
  return limpar(r)
}

/**
 * S-27, só a gestão: um lote da preparação da busca por celular (o servidor decifra e grava o hash de até 500
 * cadastros; volta só as contagens e o cursor do próximo lote). A tela repete até acabar. Do cliente vem só o cursor.
 */
export async function prepararCelulares(depois: unknown) {
  const cursor = comoTexto(depois)
  const r = await (
    await equipe()
  ).chamar(nucleo().moderacao.participantes.prepararCelulares, cursor === '' ? {} : { depois: cursor })
  return limpar(r)
}
