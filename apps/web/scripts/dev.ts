/**
 * `pnpm --filter @baly/web dev | build:dev | start | typecheck`: roda o Next com as variáveis do desenvolvimento **sem
 * copiar segredo para o apps/web**. O Next não lê o `.env.local` da raiz; este script carrega o arquivo de
 * `BALY_ENV_FILE` (ou o `.env.local` da raiz, como a CLI) no ambiente do processo do Next e nunca imprime valor: em
 * erro, só o nome das variáveis.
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
import { arquivoDeAmbiente, carregarEnvApi, EnvInvalidoError, REF_DESENVOLVIMENTO } from '@baly/core/config'

const PASTA_WEB = resolve(import.meta.dirname, '..')
const RAIZ = resolve(PASTA_WEB, '..', '..')
const COMANDOS = ['dev', 'build', 'start', 'typegen'] as const
type Comando = (typeof COMANDOS)[number]

/** Chave pública **de teste** da Cloudflare (sempre aprova): só no desenvolvimento, nunca em produção. */
const SITE_KEY_DE_TESTE = '1x00000000000000000000AA'

/** Segredos do arquivo que o servidor do site não usa: não entram no processo do Next (menor privilégio). */
const FORA_DO_SITE = ['SUPABASE_DB_PASSWORD', 'SUPABASE_ACCESS_TOKEN', 'BALY_DB_URL'] as const

function parar(mensagem: string): never {
  process.stderr.write(`[baly web] ${mensagem}\n`)
  process.exit(1)
}

function ehComando(valor: string): valor is Comando {
  return (COMANDOS as readonly string[]).includes(valor)
}

/** Carrega o arquivo, confere as variáveis dos serviços e recusa projeto que não seja o de desenvolvimento. */
function carregarAmbiente(): void {
  let caminho: string
  try {
    caminho = arquivoDeAmbiente(RAIZ).caminho
  } catch {
    parar('BALY_ENV_FILE precisa ser um caminho absoluto.')
  }
  try {
    process.loadEnvFile(caminho)
  } catch {
    parar('Não foi possível ler o arquivo de ambiente: defina BALY_ENV_FILE (caminho absoluto) antes de subir o site.')
  }
  let env: ReturnType<typeof carregarEnvApi>
  try {
    env = carregarEnvApi(process.env)
  } catch (erro) {
    parar(
      erro instanceof EnvInvalidoError
        ? `variáveis ausentes ou inválidas: ${erro.variaveis.join(', ')}`
        : 'arquivo de ambiente inválido.',
    )
  }
  if (env.modo === 'ligado' && env.ref !== REF_DESENVOLVIMENTO) {
    parar('ambiente_nao_permitido: este script só sobe o site contra o projeto de desenvolvimento ou a pilha local.')
  }
  if ((process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim() === '') {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = SITE_KEY_DE_TESTE
  }
}

const [pedido = 'dev', ...resto] = process.argv.slice(2)
if (!ehComando(pedido)) parar(`comando desconhecido: use ${COMANDOS.join(', ')}.`)
if (process.env.VERCEL === '1') parar('na Vercel, o build é o `next build` (as variáveis vêm da plataforma).')

// `typegen` só gera os tipos das rotas: não precisa (nem deve ler) o arquivo de ambiente.
if (pedido !== 'typegen') carregarAmbiente()

const ambienteDoNext: NodeJS.ProcessEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }
for (const nome of FORA_DO_SITE) Reflect.deleteProperty(ambienteDoNext, nome)

// O servidor do dev tem o poder das credenciais do dev: só nesta máquina (o Next ouviria a rede toda), a não ser que
// quem roda peça outro host com --hostname/-H.
const pedeHost = resto.some((arg) => arg === '-H' || arg === '--hostname' || arg.startsWith('--hostname='))
const host = (pedido === 'dev' || pedido === 'start') && !pedeHost ? ['--hostname', '127.0.0.1'] : []

const binario = createRequire(resolve(PASTA_WEB, 'package.json')).resolve('next/dist/bin/next')
const next = spawn(process.execPath, [binario, pedido, ...host, ...resto], {
  cwd: PASTA_WEB,
  stdio: 'inherit',
  env: ambienteDoNext,
})

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    next.kill(sinal)
  })
}
next.on('exit', (codigo) => {
  process.exit(codigo ?? 1)
})
