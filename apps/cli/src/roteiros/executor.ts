/**
 * A própria CLI como subprocesso: os roteiros de aceite são caixa-preta e chamam `node apps/cli/src/main.ts`, o mesmo
 * que o `pnpm cli` roda, como o responsável chamaria. Nos testes, o executor é um dublê.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { FonteDeEnv } from '@baly/core/config'

export interface ChamadaDaCli {
  /** Argumentos depois de `pnpm cli`. */
  readonly args: readonly string[]
  /** Entrada padrão (a senha vai por aqui, nunca em argumento). Sem ela, a entrada fecha vazia. */
  readonly entrada?: string
  /** Variáveis acrescentadas ao ambiente do processo (contexto sintético da persona). */
  readonly env?: Readonly<Record<string, string>>
}

export interface RespostaDaCli {
  /** Código de saída; nulo quando o processo não terminou sozinho (tempo esgotado, sinal ou falha ao iniciar). */
  readonly codigo: number | null
  readonly saida: string
  readonly erro: string
  readonly ms: number
}

export type ExecutorDaCli = (chamada: ChamadaDaCli) => Promise<RespostaDaCli>

/** Um passo do roteiro nunca leva tanto: passou disso, o processo é encerrado. */
export const TEMPO_LIMITE_MS = 90_000
/** Saída acima disso é sinal de problema: o processo é encerrado e o que veio até ali fica. */
const SAIDA_MAXIMA = 1024 * 1024

export function executorDaCli(raiz: string, envBase: FonteDeEnv = process.env): ExecutorDaCli {
  const main = join(raiz, 'apps', 'cli', 'src', 'main.ts')
  return (chamada) =>
    new Promise((resolve) => {
      const inicio = performance.now()
      const ms = () => Math.round(performance.now() - inicio)
      const filho = spawn(process.execPath, [main, ...chamada.args], {
        cwd: raiz,
        env: { ...envBase, ...chamada.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        timeout: TEMPO_LIMITE_MS,
      })
      const saida: Buffer[] = []
      const erro: Buffer[] = []
      let tamanho = 0
      const juntar = (destino: Buffer[]) => (parte: Buffer) => {
        tamanho += parte.length
        if (tamanho <= SAIDA_MAXIMA) destino.push(parte)
        else filho.kill()
      }
      filho.stdout.on('data', juntar(saida))
      filho.stderr.on('data', juntar(erro))
      // O processo pode terminar antes de ler a entrada (EPIPE): não é erro do roteiro.
      filho.stdin.on('error', () => undefined)
      filho.on('error', () => {
        resolve({ codigo: null, saida: '', erro: 'não foi possível iniciar a CLI', ms: ms() })
      })
      filho.on('close', (codigo) => {
        resolve({
          codigo,
          saida: Buffer.concat(saida).toString('utf8'),
          erro: Buffer.concat(erro).toString('utf8'),
          ms: ms(),
        })
      })
      filho.stdin.end(chamada.entrada ?? '')
    })
}
