import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation'

/**
 * S-29 (P-344): uma Server Action que falha inteira (rede, tempo esgotado, 5xx da Vercel, deploy no meio) rejeita a
 * promessa. Dentro de uma transição, isso derrubava a tela do cupom na página de erro de `/app` ("Algo deu errado.
 * Tente de novo."), perdia o que foi preenchido e, quando o banco já tinha gravado, escondia o cupom criado. Aqui a
 * rejeição vira o resultado `sem_resposta`, que cada tela trata no passo certo. Resposta do serviço (sucesso ou erro
 * tratado) passa como está, e o redirecionamento e o "não encontrado" do Next continuam com o Next. A ação que o
 * servidor não conhece (aba aberta de antes de um deploy, fora da Skew Protection) também segue lançada: tocar de novo
 * falharia igual para sempre, e a página de erro recarrega a página no "Tentar de novo".
 */
export interface SemResposta {
  readonly ok: false
  readonly erro: 'sem_resposta'
}

export const SEM_RESPOSTA: SemResposta = { ok: false, erro: 'sem_resposta' }

export async function semQueda<T>(chamada: () => Promise<T>): Promise<T | SemResposta> {
  try {
    return await chamada()
  } catch (erro) {
    unstable_rethrow(erro)
    if (unstable_isUnrecognizedActionError(erro)) throw erro
    return SEM_RESPOSTA
  }
}

/** O `idem` de um envio e o conteúdo que ele levou (S-29). */
export interface Tentativa {
  readonly idem: string
  readonly assinatura: string
}

/**
 * S-29: o `idem` acompanha o conteúdo do envio. Repetir o mesmo conteúdo (o 2º toque depois de um envio sem resposta)
 * leva o mesmo `idem`: se o 1º gravou, o banco devolve o mesmo cupom, sem duplicar. Com a chave, a foto ou os itens
 * mudados, vai um `idem` novo: com o antigo, o banco devolveria o cupom do 1º toque como se fosse o conteúdo novo.
 */
export function proximaTentativa(anterior: Tentativa | null, assinatura: string, novoIdem: () => string): Tentativa {
  return anterior !== null && anterior.assinatura === assinatura ? anterior : { idem: novoIdem(), assinatura }
}
