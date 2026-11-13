'use server'

import { revalidatePath } from 'next/cache'
import { admin } from '@baly/core/admin'
import { equipe, limpar } from '@/lib/servicos'
import { comoTexto, texto } from '@/lib/equipe/formulario'
import { pedidoMudou } from '@/lib/lgpd/gestao'

/**
 * Ações do atendimento LGPD pela gestão (S-10, 12/11): liberar a cópia (acesso), excluir os dados (e, ao repetir,
 * encerrar o acesso que faltou) e responder sem atender (exclusão, motivo da lista fixa). A entrada é só o protocolo
 * (e o motivo, do formulário): a gestão nunca manda nem recebe `user_id`, e o que cada pedido aceita quem decide é o
 * banco, sob trava. Depois de uma ação aceita, a lista (totais e contador do menu) e o pedido são relidos, pelo
 * protocolo que o banco devolveu. Depois de uma recusa que diz que o pedido mudou (`pedidoMudou`: trava nova, outra
 * pessoa já atendeu, login ainda aberto), também: a página volta com o estado de agora, pelo protocolo pedido, só se
 * ele tiver o formato (nunca um caminho montado com outra coisa).
 */
function releitura(protocolo: string): void {
  revalidatePath('/admin/lgpd')
  revalidatePath(`/admin/lgpd/${protocolo}`)
}

/** O formato do protocolo (o mesmo do núcleo), para reler o pedido quando a resposta não traz o protocolo. */
const PROTOCOLO = /^LGPD-\d{6,12}$/

function releituraDepoisDaRecusa(erro: string, protocolo: string): void {
  if (pedidoMudou(erro) && PROTOCOLO.test(protocolo)) releitura(protocolo)
}

/** Acesso pendente → o titular baixa os dados no site por 7 dias (aviso no sino e e-mail só com o protocolo). */
export async function liberarLgpd(protocolo: unknown) {
  const pedido = comoTexto(protocolo)
  const r = await (await equipe()).chamar(admin.lgpdLiberar, { protocolo: pedido })
  if (r.ok) releitura(r.dados.protocolo)
  else releituraDepoisDaRecusa(r.erro, pedido)
  return limpar(r)
}

/**
 * Exclusão pendente → apaga os dados e encerra o login; na exclusão já feita sem o login encerrado, conclui. Com
 * `login_nao_encerrado` os dados já saíram (o banco mudou): relê também, e o pedido volta com "Encerrar o acesso".
 */
export async function excluirLgpd(protocolo: unknown) {
  const pedido = comoTexto(protocolo)
  const r = await (await equipe()).chamar(admin.lgpdExcluir, { protocolo: pedido })
  if (r.ok) releitura(r.dados.protocolo)
  else releituraDepoisDaRecusa(r.erro, pedido)
  return limpar(r)
}

/** Exclusão pendente → respondida sem atender, com o motivo da lista (sem texto livre). */
export async function responderLgpd(protocolo: unknown, form: FormData) {
  const pedido = comoTexto(protocolo)
  const r = await (await equipe()).chamar(admin.lgpdResponder, { protocolo: pedido, motivo: texto(form, 'motivo') })
  if (r.ok) releitura(r.dados.protocolo)
  else releituraDepoisDaRecusa(r.erro, pedido)
  return limpar(r)
}
