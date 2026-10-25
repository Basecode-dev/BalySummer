/**
 * API que os ataques, a matriz e os roteiros usam: a do `BalySummer` (credenciais do dev) ou a da pilha local do CI
 * (`BALY_MODO=local`). Eles criam e apagam contas de teste, então só rodam nesses dois lugares (D37).
 *
 * As variáveis e o modo vêm do core (`carregarEnvApi`, o mesmo leitor dos serviços), e o ref do dev é o
 * `REF_DESENVOLVIMENTO` (P-013, P-014): uma validação só para o modo local e uma lista só para o projeto de dev.
 */
import { carregarEnvApi, ehAmbienteDeDesenvolvimento, EnvInvalidoError, modoDoAmbiente } from '@baly/core/config'
import type { EnvApi, FonteDeEnv } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'

export interface AlvoDaApi {
  readonly modo: 'ligado' | 'local'
  /** Ref do projeto ligado; nulo na pilha local. */
  readonly projeto: string | null
  readonly url: string
  readonly chavePublicavel: string
  /** Só para criar e apagar as contas de teste (API de administração do Auth). Nunca vai para uma sonda. */
  readonly chaveSecreta: string
}

const ehDesenvolvimento = (alvo: Pick<AlvoDaApi, 'modo' | 'projeto'>) =>
  ehAmbienteDeDesenvolvimento({ modo: alvo.modo, ref: alvo.projeto })

export function alvoDaApi(env: FonteDeEnv): AlvoDaApi {
  let api: EnvApi
  try {
    api = carregarEnvApi(env)
  } catch (erro) {
    // No modo local, a dica de onde tirar as chaves; no ligado, o erro do core (nomes das variáveis) basta.
    if (erro instanceof EnvInvalidoError && !erro.variaveis.includes('BALY_MODO') && modoDoAmbiente(env) === 'local') {
      const nomes = erro.variaveis.join(' e ')
      throw new ErroDeUso(
        `No modo local, preencha ${nomes}: as chaves de \`supabase status -o env\` (BALY_API_URL só em loopback) ` +
          'e o chaveiro e o pepper gerados só para o CI.',
      )
    }
    throw erro
  }
  const alvo: AlvoDaApi = {
    modo: api.modo,
    projeto: api.ref,
    url: api.SUPABASE_URL,
    chavePublicavel: api.SUPABASE_PUBLISHABLE_KEY,
    chaveSecreta: api.SUPABASE_SECRET_KEY,
  }
  if (!ehDesenvolvimento(alvo)) {
    throw new ErroDeUso('Os ataques com contas de teste só rodam no projeto de desenvolvimento ou na pilha local.')
  }
  return alvo
}

/**
 * Token de teste oficial do Turnstile (documentação da Cloudflare): os segredos de teste o aceitam, e um segredo de
 * produção o recusa. As personas o mandam ao CAPTCHA do próprio Auth, e os roteiros, ao Turnstile dos serviços.
 */
export const TOKEN_DE_TESTE_TURNSTILE = 'XXXX.DUMMY.TOKEN.XXXX'

/**
 * O token fictício, só para o projeto de desenvolvimento e a pilha local, onde o segredo do Turnstile é o de teste
 * (P-047). Em qualquer outro alvo, recusa antes de qualquer requisição: nenhum atalho de teste chega a outro projeto.
 * Fica na CLI, nunca no core.
 */
export function tokenTurnstileDeTeste(alvo: Pick<AlvoDaApi, 'modo' | 'projeto'>): string {
  if (!ehDesenvolvimento(alvo)) {
    throw new ErroDeUso('O token de teste do Turnstile só vale no projeto de desenvolvimento ou na pilha local.')
  }
  return TOKEN_DE_TESTE_TURNSTILE
}
