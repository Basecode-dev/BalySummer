import { z } from 'zod'
import { falha, ok } from '../nucleo/erros.ts'
import { servicoPublico } from '../nucleo/servico.ts'
import { saidaSessao } from './esquemas.ts'
import { classificarErroDoAuth, detalheDoAuth, encerrarSemVerificar, sessaoDoAuth } from './regras.ts'

/**
 * `conta renovar` (arquitetura do apps/web §2, decisão do coordenador de 04/11): a borda do site (`proxy.ts`) troca
 * o refresh token do cookie `HttpOnly` por uma sessão nova quando o access token está para vencer. Serve ao
 * participante e à equipe (o Auth mantém o `aal` da sessão; as 8 h da equipe continuam conferidas no banco).
 *
 * Sem Turnstile (ninguém vê a renovação) e sem função SQL: quem decide se a sessão ainda vale é o Auth, que recusa o
 * refresh token de uma sessão encerrada (sair, troca de senha) ou reusado fora da janela. O cliente do Auth leva o
 * `Sb-Forwarded-For` do `IpConfiavel` (os limites de renovação por IP do Auth valem por participante). O token novo
 * passa pela mesma `getClaims` de qualquer outro antes de sair; a sessão só sai para o adaptador (cookie).
 */

/** O refresh token do Supabase é opaco: texto imprimível, sem espaço; o teto só barra lixo grande. */
export const entradaRenovar = z.strictObject({
  refresh_token: z
    .string()
    .min(8)
    .max(512)
    .regex(/^[\x21-\x7e]+$/),
})

export const saidaRenovacao = z.object({ sessao: saidaSessao })

/** Recusas do Auth que só dizem "esta sessão acabou": respondidas sem registro (são o caminho normal de quem saiu). */
const SESSAO_ACABOU: ReadonlySet<string> = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_not_found',
  'user_banned',
])

export const renovar = servicoPublico({
  nome: 'conta.renovar',
  entrada: entradaRenovar,
  saida: saidaRenovacao,
  executar: async (dados, ajuda) => {
    const { data, error } = await ajuda.auth().refreshSession({ refresh_token: dados.refresh_token })
    if (error !== null) {
      const tipo = classificarErroDoAuth(error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      if (!SESSAO_ACABOU.has(error.code ?? '')) ajuda.registrar(detalheDoAuth('refreshSession', error))
      return falha('sessao_encerrada')
    }
    const nova = data.session
    if (nova === null) return falha('sessao_encerrada')

    const verificada = await ajuda.comSessao(nova.access_token)
    if (!verificada.ok) {
      // Sem as chaves públicas (JWKS) agora: a borda tenta de novo na próxima requisição (janela de reuso do Auth).
      if (verificada.erro === 'servico_pausado') return verificada
      // Token que o próprio Auth emitiu e não verifica: a sessão nova não fica aberta sem dono.
      return encerrarSemVerificar(ajuda, nova.access_token)
    }
    return ok({ sessao: sessaoDoAuth(nova) })
  },
})
