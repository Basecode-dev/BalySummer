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
}

/** Um cenário do portão de fim de fase (plano §8, coluna "Portão"; skill cli-backend §5). */
export interface Cenario {
  readonly id: string
  /** O que um atacante, ou um descuido, tentaria. */
  readonly ataque: string
  executar(contexto: ContextoDeAtaque): Promise<ResultadoDoCenario>
}
