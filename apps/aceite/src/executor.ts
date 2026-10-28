/**
 * Executa a própria CLI (`node apps/cli/src/main.ts <args>`) como subprocesso: `spawn` **sem shell**, argumentos em
 * lista, entrada padrão fechada vazia, saída com teto e tempo limite (o processo, e no Windows a árvore dele, é
 * encerrado se passar). Testes: `executor.test.ts`.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'

export interface PedidoDeExecucao {
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly tempoLimiteMs: number
}

export interface ResultadoBruto {
  /** Nulo quando o processo não terminou sozinho (tempo esgotado, saída grande demais ou falha ao iniciar). */
  readonly codigo: number | null
  readonly saida: string
  readonly erro: string
  readonly ms: number
  readonly tempoEsgotado: boolean
}

export type Executor = (pedido: PedidoDeExecucao) => Promise<ResultadoBruto>

/**
 * Variáveis que a CLI filha **não** herda do terminal de quem subiu o front: credenciais, o modo, a depuração (que
 * imprime pilhas), outro arquivo de ambiente e `NODE_OPTIONS`. A CLI lê tudo do arquivo de ambiente que a trava
 * conferiu, e só dele.
 */
const NAO_HERDA =
  /^(?:SUPABASE_|BALY_|APP_ENCRYPTION_KEY$|CPF_HMAC_PEPPER$|SIGNALS_HMAC_KEY$|TURNSTILE_|NODE_OPTIONS$)/i

export function ambienteDoFilho(
  base: Readonly<Record<string, string | undefined>>,
  extras: Readonly<Record<string, string>>,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [nome, valor] of Object.entries(base)) {
    if (valor !== undefined && !NAO_HERDA.test(nome)) env[nome] = valor
  }
  return { ...env, ...extras }
}

/** Acima disso (a matriz completa tem algumas centenas de KB), algo deu errado: o processo é encerrado. */
const SAIDA_MAXIMA = 16 * 1024 * 1024

/** `taskkill` pelo caminho absoluto (nunca pelo PATH): encerra também os netos (os passos dos roteiros). */
function encerrarArvore(pid: number | undefined): void {
  if (process.platform !== 'win32' || pid === undefined) return
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
  const filho = spawn(taskkill, ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  filho.on('error', () => undefined)
}

export function criarExecutor(opcoes: {
  readonly programa: string
  readonly prefixo: readonly string[]
  readonly cwd: string
}): Executor {
  return (pedido) =>
    new Promise((resolve) => {
      const inicio = performance.now()
      const ms = () => Math.round(performance.now() - inicio)
      const filho = spawn(opcoes.programa, [...opcoes.prefixo, ...pedido.args], {
        cwd: opcoes.cwd,
        env: pedido.env,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      const saida: Buffer[] = []
      const erro: Buffer[] = []
      let tamanho = 0
      let tempoEsgotado = false
      let terminou = false

      const encerrar = () => {
        encerrarArvore(filho.pid)
        filho.kill()
      }
      const relogio = setTimeout(() => {
        tempoEsgotado = true
        encerrar()
      }, pedido.tempoLimiteMs)

      const juntar = (destino: Buffer[]) => (parte: Buffer) => {
        tamanho += parte.length
        if (tamanho <= SAIDA_MAXIMA) destino.push(parte)
        else encerrar()
      }
      filho.stdout.on('data', juntar(saida))
      filho.stderr.on('data', juntar(erro))
      // O processo pode terminar antes de ler a entrada (EPIPE): não é erro.
      filho.stdin.on('error', () => undefined)

      const fim = (codigo: number | null, mensagem?: string) => {
        if (terminou) return
        terminou = true
        clearTimeout(relogio)
        resolve({
          codigo: tempoEsgotado ? null : codigo,
          saida: Buffer.concat(saida).toString('utf8'),
          erro: mensagem ?? Buffer.concat(erro).toString('utf8'),
          ms: ms(),
          tempoEsgotado,
        })
      }
      filho.on('error', () => {
        fim(null, 'não foi possível iniciar a CLI')
      })
      filho.on('close', (codigo) => {
        fim(codigo)
      })
      // A CLI lê senha e código da entrada padrão: aqui ela fecha vazia (o modo explorar usa a senha da persona).
      filho.stdin.end('')
    })
}

/** A CLI do repositório, como o `pnpm cli` roda. */
export function executorDaCli(raiz: string): Executor {
  return criarExecutor({
    programa: process.execPath,
    prefixo: [join(raiz, 'apps', 'cli', 'src', 'main.ts')],
    cwd: raiz,
  })
}
