import type { CodigoErro } from '@baly/core/erros'
import { mensagem } from '@/lib/mensagens'
import type { Resposta } from '@/lib/servicos'
import { IDADE_MINIMA } from '@/lib/validacao/cadastro'

/**
 * O texto de `menor_de_idade` tem `{idade}`; o serviço devolve o código do campo sem o número. Serve ao cadastro
 * (`criarConta`) e à correção do cadastro (`alterarDadosAcao`, S-11). Puro: não chama nada.
 */
export function comIdade<T, C extends CodigoErro>(r: Resposta<T, C>): Resposta<T, C> {
  if (r.ok || r.campos?.nascimento?.erro !== 'menor_de_idade') return r
  return {
    ...r,
    campos: {
      ...r.campos,
      nascimento: { erro: 'menor_de_idade', mensagem: mensagem('menor_de_idade', { idade: IDADE_MINIMA }) },
    },
  }
}
