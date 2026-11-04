'use server'

import { redirect } from 'next/navigation'
import { conta } from '@baly/core/conta'
import { apagarSessao, participante } from '@/lib/servicos'

/**
 * Sair (E4): `conta.sair` encerra as sessões no Auth e os cookies do participante saem **em qualquer resultado**
 * (inclusive `nao_autenticado`, falha passageira ou exceção). A sessão da equipe, se houver, continua. Volta ao início.
 */
export async function sairAcao(): Promise<never> {
  try {
    await (await participante()).chamar(conta.sair, {})
  } catch {
    // O resultado não muda nada: os cookies saem do mesmo jeito.
  } finally {
    await apagarSessao('participante')
  }
  redirect('/')
}
