import type { FonteDeEnv } from '@baly/core/config'

export interface ContextoDeAtaque {
  /** Pasta raiz do repositório. */
  readonly raiz: string
  readonly env: FonteDeEnv
}

export interface ResultadoDoCenario {
  /** Verdadeiro quando a proteção segurou o ataque. */
  readonly bloqueado: boolean
  /** O que foi tentado e o que se observou. Nunca contém segredo. */
  readonly evidencia: string
  /**
   * Verdadeiro quando o cenário não pôde ser tentado neste ambiente. Não conta como bloqueado nem como falha:
   * aparece à parte, com o motivo em `evidencia`.
   */
  readonly naoSeAplica?: boolean
}

/** Um cenário do portão de fim de fase (plano §8, coluna "Portão"; skill cli-backend §5). */
export interface Cenario {
  readonly id: string
  /** O que um atacante, ou um descuido, tentaria. */
  readonly ataque: string
  executar(contexto: ContextoDeAtaque): Promise<ResultadoDoCenario>
}
