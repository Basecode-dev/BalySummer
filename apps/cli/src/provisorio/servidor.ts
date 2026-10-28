/**
 * `pnpm app`: sobe o **app provisório** (cliente e auditor) em http://127.0.0.1:4591/, só nesta máquina e só no
 * projeto de desenvolvimento, com dados fictícios. A página chama ações de uma lista branca; o servidor, como a CLI,
 * é o adaptador: guarda as sessões das personas de teste, cria o contexto (IP, aparelho) e chama os serviços de
 * `@baly/core` com a sessão real de cada uma. Será descartado quando entrar o front do colega (P-169).
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { arquivoDeAmbiente, carregarEnvApi, REF_DESENVOLVIMENTO } from '@baly/core/config'
import { criarArmazemDeFotos, criarServicosDoCupom } from '@baly/core/cupom'
import { criarDbAdmin } from '@baly/core/db'
import { criarAssinadorDeFotos, criarServicosDaModeracao } from '@baly/core/moderacao'
import { dependenciasPadrao, hashesDoContextoPadrao } from '@baly/core/nucleo'
import { exigirAmbienteDeDesenvolvimento } from '../dev/ambiente.ts'
import { ErroDeUso } from '../saida.ts'
import { rodarAcao } from './acoes.ts'
import type { Acao, AmbienteDoApp } from './acoes.ts'
import { acoesDoAuditor, fotoDoCupom } from './auditor.ts'
import { acoesDoCliente } from './cliente.ts'
import { criarTratador } from './http.ts'
import { pastasDoApp } from './personas.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')
const HOST = '127.0.0.1'
const PORTA = 4591

const escrever = (linhas: readonly string[]) => {
  process.stdout.write(`${linhas.join('\n')}\n`)
}
const depurar = process.env.BALY_DEPURAR === '1'

/** Como a CLI: o arquivo de `BALY_ENV_FILE` (ou o `.env.local` da raiz) entra no processo. Só nomes em erro. */
function carregarAmbiente(): AmbienteDoApp {
  const arquivo = arquivoDeAmbiente(RAIZ)
  try {
    process.loadEnvFile(arquivo.caminho)
  } catch {
    throw new ErroDeUso('Não foi possível ler o arquivo de ambiente: defina BALY_ENV_FILE antes do pnpm app.')
  }
  const env = carregarEnvApi(process.env)
  // Trava do dev: só o BalySummer (ou a pilha local do CI). Qualquer outro projeto, nem sobe.
  exigirAmbienteDeDesenvolvimento(env)
  const deps = dependenciasPadrao(env, {
    falhou: (r) => {
      if (depurar) escrever([`[registro] ${r.servico} · ${r.etapa} · ${r.detalhe}`])
    },
  })
  const storage = criarDbAdmin(env).storage
  const pastas = pastasDoApp(process.env)
  return {
    raiz: RAIZ,
    fonte: process.env,
    env,
    deps,
    cupom: criarServicosDoCupom({ fotos: criarArmazemDeFotos(storage), hashes: hashesDoContextoPadrao() }),
    moderacao: criarServicosDaModeracao({ fotos: criarAssinadorDeFotos(storage) }),
    pastaClientes: pastas.clientes,
    pastaEquipe: pastas.equipe,
  }
}

let amb: AmbienteDoApp
try {
  amb = carregarAmbiente()
} catch (erro) {
  const motivo = erro instanceof Error && erro.name !== 'Error' ? erro.message : 'arquivo de ambiente inválido'
  escrever([`O app provisório não subiu: ${motivo}`])
  process.exit(1)
}

const estado: Acao = (ambiente, _pedido, rastro) =>
  Promise.resolve(
    rastro.sucesso({
      projeto: ambiente.env.ref ?? 'pilha local',
      desenvolvimento: ambiente.env.ref === REF_DESENVOLVIMENTO || ambiente.env.modo === 'local',
    }),
  )

const ACOES: Readonly<Record<string, Acao>> = { 'app.estado': estado, ...acoesDoCliente, ...acoesDoAuditor }

const aoFalhar = (erro: unknown) => {
  if (depurar && erro instanceof Error) escrever([erro.stack ?? erro.message])
}

// Um token novo a cada início: vai embutido na página e é exigido em toda chamada da API.
const token = randomBytes(32).toString('base64url')

const servidor = createServer(
  criarTratador({
    token,
    porta: PORTA,
    pastaPublica: join(import.meta.dirname, 'publico'),
    executor: {
      acoes: new Set(Object.keys(ACOES)),
      acao: (nome, persona, dados) => {
        const acao = ACOES[nome]
        if (acao === undefined) throw new Error('acao_desconhecida')
        return rodarAcao(acao, amb, { persona, dados }, aoFalhar)
      },
      foto: async (persona, dados) => {
        let resposta: Awaited<ReturnType<typeof fotoDoCupom>> | undefined
        const r = await rodarAcao(
          async (ambiente, pedido, rastro) => {
            resposta = await fotoDoCupom(ambiente, pedido)
            return resposta.ok ? rastro.sucesso(null) : resposta.resposta
          },
          amb,
          { persona, dados },
          aoFalhar,
        )
        return resposta?.ok === true ? resposta : { ok: false, resposta: r }
      },
    },
  }),
)
// O TOTP pode esperar a virada do passo (até ~3 s) e a foto vai e volta do Storage: tempo de sobra, mas finito.
servidor.headersTimeout = 10_000
servidor.requestTimeout = 90_000

servidor.on('error', (erro: NodeJS.ErrnoException) => {
  escrever([
    erro.code === 'EADDRINUSE'
      ? `A porta ${String(PORTA)} já está em uso: feche o outro "pnpm app" (ou o programa que a usa) e tente de novo.`
      : `Não foi possível subir o app provisório (${erro.code ?? erro.name}).`,
  ])
  process.exitCode = 1
})

servidor.listen(PORTA, HOST, () => {
  escrever([
    '',
    'App provisório do Vai de Baly (cliente e auditor) · PROVISÓRIO · só no desenvolvimento, com dados fictícios',
    '',
    `  Abra no navegador:  http://${HOST}:${String(PORTA)}/`,
    '',
    `  Projeto-alvo: ${amb.env.ref === REF_DESENVOLVIMENTO ? 'BalySummer (desenvolvimento) ✓' : 'pilha local do CI'}`,
    '  Para parar o servidor: Ctrl+C.',
    '',
  ])
})
