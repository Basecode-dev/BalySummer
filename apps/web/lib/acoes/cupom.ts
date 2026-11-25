'use server'

import { revalidatePath } from 'next/cache'
import {
  checarChave,
  corrigirCupom,
  enviarCupom,
  MAX_FOTOS_POR_CUPOM,
  MAX_ITENS_POR_CUPOM,
  reenviarCupom,
} from '@baly/core/cupom'
import type { ServicosDoCupom } from '@baly/core/cupom'
import { historicoCupons } from '@baly/core/leituras'
import { comRotulo } from '@/lib/dados/participante'
import type { PaginaDeCupons } from '@/lib/dados/participante'
import { campo, itensDoCliente, texto, textos } from '@/lib/cupom/entrada'
import { mensagem } from '@/lib/mensagens'
import { limpar, nucleo, participante } from '@/lib/servicos'
import type { Resposta, RespostaFalha } from '@/lib/servicos'

/**
 * Cupom em passos (K1 a K14) e reenvio (K6). Cada ação lê os campos do cliente um a um (nunca o objeto inteiro) e
 * devolve `limpar(resposta)`. Do cliente vêm só a chave (o texto do QR fica no aparelho), o token do Turnstile, os
 * `foto_id`, os itens (SKU e quantidade), o protocolo e o `idem`; nunca pontos, status, URL ou caminho de foto.
 */

const UUID = 36

function falhaInterna(): RespostaFalha {
  return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
}

/** Os serviços do cupom que precisam do Storage; sem ambiente, `null` (a ação responde `erro_interno`). */
function servicosDoCupom(): ServicosDoCupom | null {
  try {
    return nucleo().cupom
  } catch {
    return null
  }
}

/** K1/K2 → K3: só a chave (até 100 caracteres; o serviço normaliza e confere). */
export async function checarChaveAcao(chave: unknown) {
  return limpar(await (await participante()).chamar(checarChave, { chave: texto(chave, 100) }))
}

/** K7: a URL de upload, com o único Turnstile do cupom. */
export async function pedirUploadAcao(turnstile: unknown) {
  const cupom = servicosDoCupom()
  if (cupom === null) return limpar(falhaInterna())
  return limpar(await (await participante()).chamar(cupom.pedirUpload, { turnstile: texto(turnstile, 4096) }))
}

/** K9: processa a foto que o navegador já enviou (só o `foto_id`). */
export async function processarFotoAcao(fotoId: unknown) {
  const cupom = servicosDoCupom()
  if (cupom === null) return limpar(falhaInterna())
  return limpar(await (await participante()).chamar(cupom.processarFoto, { foto_id: texto(fotoId, UUID) }))
}

/** K13 → K14. Repetir com o mesmo `idem` devolve o mesmo cupom. */
export async function enviarCupomAcao(entrada: unknown) {
  const r = await (
    await participante()
  ).chamar(enviarCupom, {
    chave: texto(campo(entrada, 'chave'), 100),
    fotos: textos(campo(entrada, 'fotos'), MAX_FOTOS_POR_CUPOM, UUID),
    itens: itensDoCliente(campo(entrada, 'itens'), MAX_ITENS_POR_CUPOM),
    idem: texto(campo(entrada, 'idem'), UUID),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}

/** K6: foto nova de um cupom reprovado com reenvio permitido (chave, itens e pontos vêm do primeiro envio). */
export async function reenviarCupomAcao(entrada: unknown) {
  const r = await (
    await participante()
  ).chamar(reenviarCupom, {
    protocolo: texto(campo(entrada, 'protocolo'), 20),
    fotos: textos(campo(entrada, 'fotos'), MAX_FOTOS_POR_CUPOM, UUID),
    idem: texto(campo(entrada, 'idem'), UUID),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}

/**
 * S-14: a correção do cupom devolvido pela equipe: os itens (todos, como no envio) e, se houver, a foto nova. Repetir
 * com o mesmo `idem` devolve a mesma correção.
 */
export async function corrigirCupomAcao(entrada: unknown) {
  const r = await (
    await participante()
  ).chamar(corrigirCupom, {
    protocolo: texto(campo(entrada, 'protocolo'), 20),
    itens: itensDoCliente(campo(entrada, 'itens'), MAX_ITENS_POR_CUPOM),
    fotos: textos(campo(entrada, 'fotos'), MAX_FOTOS_POR_CUPOM, UUID),
    idem: texto(campo(entrada, 'idem'), UUID),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}

/** H2: a página seguinte do histórico de notas ("Carregar mais"), com o rótulo do status. */
export async function maisCuponsAcao(cursor: unknown): Promise<Resposta<PaginaDeCupons>> {
  const c = texto(cursor, 400)
  if (c === '') return limpar(falhaInterna())
  const r = await (await participante()).chamar(historicoCupons, { cursor: c })
  return limpar(
    r.ok ? { ok: true, dados: { itens: r.dados.itens.map(comRotulo), proximo_cursor: r.dados.proximo_cursor } } : r,
  )
}
