/**
 * `pnpm --filter @baly/web dev | build:dev | start | typecheck`: roda o Next com as variáveis do desenvolvimento **sem
 * copiar segredo para o apps/web**. O Next não lê o `.env.local` da raiz; este script lê o arquivo de `BALY_ENV_FILE`
 * (ou o `.env.local` da raiz, como a CLI) e passa ao processo do Next **só** o que o servidor do site usa, por lista de
 * permissão (`scripts/ambiente.ts`): senha do banco, token de gestão e qualquer outra variável do arquivo ou do
 * terminal ficam de fora. Nunca imprime valor: em erro, só o nome das variáveis.
 *
 *   $env:BALY_ENV_FILE = 'C:\caminho\absoluto\.env.local'   # PowerShell
 *   pnpm --filter @baly/web dev
 *
 * Trava do desenvolvimento: com o projeto ligado (`BALY_MODO` vazio), só sobe contra o `BalySummer`; a pilha local do
 * CI (`BALY_MODO=local`) também vale. Na Vercel não roda: lá o build é o `next build` e as variáveis vêm da plataforma.
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { prepararAmbiente } from './ambiente.ts'

const PASTA_WEB = resolve(import.meta.dirname, '..')
const RAIZ = resolve(PASTA_WEB, '..', '..')
const COMANDOS = ['dev', 'build', 'start', 'typegen'] as const
type Comando = (typeof COMANDOS)[number]

function parar(mensagem: string): never {
  process.stderr.write(`[baly web] ${mensagem}\n`)
  process.exit(1)
}

function ehComando(valor: string): valor is Comando {
  return (COMANDOS as readonly string[]).includes(valor)
}

const [pedido = 'dev', ...resto] = process.argv.slice(2)
if (!ehComando(pedido)) parar(`comando desconhecido: use ${COMANDOS.join(', ')}.`)
if (process.env.VERCEL === '1') parar('na Vercel, o build é o `next build` (as variáveis vêm da plataforma).')

// `typegen` só gera os tipos das rotas: não precisa (nem deve ler) o arquivo de ambiente.
const preparo = prepararAmbiente(process.env, RAIZ, pedido !== 'typegen')
if (!preparo.ok) parar(preparo.mensagem)

// O servidor do dev tem o poder das credenciais do dev: só nesta máquina (o Next ouviria a rede toda), a não ser que
// quem roda peça outro host com --hostname/-H.
const pedeHost = resto.some((arg) => arg === '-H' || arg === '--hostname' || arg.startsWith('--hostname='))
const host = (pedido === 'dev' || pedido === 'start') && !pedeHost ? ['--hostname', '127.0.0.1'] : []

const binario = createRequire(resolve(PASTA_WEB, 'package.json')).resolve('next/dist/bin/next')
const next = spawn(process.execPath, [binario, pedido, ...host, ...resto], {
  cwd: PASTA_WEB,
  stdio: 'inherit',
  env: preparo.env,
})

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    next.kill(sinal)
  })
}
next.on('exit', (codigo) => {
  process.exit(codigo ?? 1)
})
