/**
 * `apps/cli/src/dev/`: atalhos **só de desenvolvimento** (P-030). Aqui, e só aqui, mora o `generateLink` (o lint o
 * proíbe no resto do código): ele não envia e-mail, entrega o código de qualquer conta e cria usuário com o
 * `magiclink`. Por isso todo atalho começa recusando qualquer projeto que não seja o de desenvolvimento.
 */
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'

/** Código só da CLI de desenvolvimento, fora do contrato das telas (DECISOES-DIA-0 §4.4). */
export const AMBIENTE_NAO_PERMITIDO = 'ambiente_nao_permitido'
/** Texto da S-02 para o código acima. */
export const MENSAGEM_AMBIENTE_NAO_PERMITIDO = 'Comando de teste: só no projeto de desenvolvimento.'

/** Recusa de um atalho de desenvolvimento: a CLI imprime `ambiente_nao_permitido` (também no `--json`). */
export class ErroAmbienteNaoPermitido extends ErroDeUso {
  constructor(detalhe: string) {
    super(`${AMBIENTE_NAO_PERMITIDO}: ${detalhe}`)
    this.name = 'ErroAmbienteNaoPermitido'
  }
}

/**
 * Aceita só o `BalySummer` (`REF_DESENVOLVIMENTO`) ou a pilha local descartável do CI (`BALY_MODO=local`, que só
 * aceita endereço de loopback). Qualquer outro projeto, inclusive o de produção, é recusado antes de qualquer chamada.
 */
export function exigirAmbienteDeDesenvolvimento(env: Pick<EnvApi, 'modo' | 'ref'>): void {
  if (env.modo === 'local') return
  if (env.ref !== REF_DESENVOLVIMENTO) {
    throw new ErroAmbienteNaoPermitido(
      'os atalhos de desenvolvimento só rodam no projeto de desenvolvimento ou na pilha local.',
    )
  }
}
