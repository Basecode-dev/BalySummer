'use server'

import { revalidatePath } from 'next/cache'
import { conta } from '@baly/core/conta'
import { limpar, participante } from '@/lib/servicos'

/**
 * Perfil e LGPD (F2 a F5). Cada entrada é montada aqui, campo a campo, a partir de um valor fechado (booleano ou um
 * dos dois tipos de pedido); nada do cliente passa direto ao serviço.
 */

/** F2: consentimento de marketing (opcional e separado, regulamento 11.4). */
export async function alterarMarketingAcao(marketing: unknown) {
  const r = await (await participante()).chamar(conta.alterarMarketing, { marketing: marketing === true })
  if (r.ok) revalidatePath('/app/perfil')
  return limpar(r)
}

/** F3/F4: só registra o pedido e devolve o prazo; repetido com outro aberto, o mesmo protocolo. */
export async function pedirLgpdAcao(tipo: unknown) {
  const r = await (await participante()).chamar(conta.pedirLgpd, { tipo: tipo === 'exclusao' ? 'exclusao' : 'acesso' })
  if (r.ok) revalidatePath('/app/perfil')
  return limpar(r)
}

/** F5: aceite das versões vigentes do regulamento e da privacidade (a caixa precisa estar marcada). */
export async function aceitarTermosAcao(form: FormData) {
  const r = await (
    await participante()
  ).chamar(conta.aceitarTermos, { aceite_termos: form.get('aceite_termos') === 'sim' })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}
