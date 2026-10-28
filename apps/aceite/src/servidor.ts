/**
 * `pnpm aceite`: sobe o front PROVISÓRIO de aceite do backend em http://127.0.0.1:4590/ (só nesta máquina, só no
 * projeto de desenvolvimento). Cada botão da página roda a própria CLI (`node apps/cli/src/main.ts … --json`). Será
 * descartado quando entrar o front do colega: veja `apps/aceite/LEIA-ME.md`.
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { conferirAlvo } from './alvo.ts'
import { criarTratador } from './aplicacao.ts'
import { executorDaCli } from './executor.ts'
import { textosDoFront } from './textos/index.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')
const HOST = '127.0.0.1'
const PORTA = 4590

const escrever = (linhas: readonly string[]) => {
  process.stdout.write(`${linhas.join('\n')}\n`)
}

// Um token novo a cada início: vai embutido na página e é exigido em toda chamada da API.
const token = randomBytes(32).toString('base64url')

const servidor = createServer(
  criarTratador({
    token,
    porta: PORTA,
    pastaPublica: join(import.meta.dirname, '..', 'publico'),
    executor: executorDaCli(RAIZ),
    conferirAlvo: () => conferirAlvo(RAIZ),
    textos: textosDoFront(),
  }),
)
// Os pedidos da página são pequenos: nada de conexão pendurada esperando cabeçalho ou corpo.
servidor.headersTimeout = 10_000
servidor.requestTimeout = 15_000

servidor.on('error', (erro: NodeJS.ErrnoException) => {
  escrever([
    erro.code === 'EADDRINUSE'
      ? `A porta ${String(PORTA)} já está em uso: feche o outro "pnpm aceite" (ou o programa que a usa) e tente de novo.`
      : `Não foi possível subir o front de aceite (${erro.code ?? erro.name}).`,
  ])
  process.exitCode = 1
})

servidor.listen(PORTA, HOST, () => {
  const alvo = conferirAlvo(RAIZ)
  escrever([
    '',
    'Front de aceite do backend · PROVISÓRIO · só no desenvolvimento (BalySummer), com dados fictícios',
    '',
    `  Abra no navegador:  http://${HOST}:${String(PORTA)}/`,
    '',
    alvo.ok ? '  Projeto-alvo: BalySummer (desenvolvimento) ✓' : `  Atenção: ${alvo.motivo}`,
    '  Só um comando roda por vez. Para parar o servidor: Ctrl+C.',
    '',
  ])
})
