import { resolve } from 'node:path'
import { EnvInvalidoError } from '@baly/core/config'
import type { Comando } from './comando.ts'
import { ataque } from './comandos/ataque.ts'
import { banco } from './comandos/banco.ts'
import { diagnostico } from './comandos/diagnostico.ts'
import { produtos } from './comandos/produtos.ts'
import { seed } from './comandos/seed.ts'
import { ErroDeUso, escrever, escreverErro } from './saida.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')

/** Comandos por `<área>` ou `<área> <ação>` (plano §4.3). Cada fase acrescenta os seus. */
const COMANDOS: Readonly<Record<string, Comando>> = {
  diagnostico,
  ataque,
  'banco testar': banco.testar,
  'produtos listar': produtos.listar,
  seed,
}

function ajuda(): string {
  const linhas = Object.values(COMANDOS).map((c) => `  pnpm cli ${c.uso.padEnd(28)} ${c.resumo}`)
  return ['Vai de Baly: CLI do backend', '', 'Comandos:', ...linhas].join('\n')
}

/** Lê o `.env.local` para o ambiente do processo, como o Next.js fará no site. O arquivo é opcional aqui. */
function carregarEnvLocal(): void {
  try {
    process.loadEnvFile(resolve(RAIZ, '.env.local'))
  } catch (erro) {
    const ausente = erro instanceof Error && 'code' in erro && erro.code === 'ENOENT'
    if (!ausente) throw new ErroDeUso('Não foi possível ler o .env.local: confira o formato do arquivo.')
  }
}

function resolverComando(args: readonly string[]): { comando: Comando; resto: readonly string[] } {
  const [area, acao] = args
  if (area !== undefined && acao !== undefined && !acao.startsWith('-')) {
    const composto = COMANDOS[`${area} ${acao}`]
    if (composto !== undefined) return { comando: composto, resto: args.slice(2) }
  }
  const simples = area === undefined ? undefined : COMANDOS[area]
  if (simples !== undefined) return { comando: simples, resto: args.slice(1) }
  throw new ErroDeUso(`Comando desconhecido: ${args.slice(0, 2).join(' ')}\n\n${ajuda()}`)
}

async function principal(args: readonly string[]): Promise<number> {
  if (args.length === 0 || args[0] === '--ajuda' || args[0] === '-h') {
    escrever(ajuda())
    return 0
  }
  const { comando, resto } = resolverComando(args)
  carregarEnvLocal()
  return comando.executar({ raiz: RAIZ, args: resto })
}

try {
  process.exitCode = await principal(process.argv.slice(2))
} catch (erro) {
  if (erro instanceof ErroDeUso || erro instanceof EnvInvalidoError) {
    escreverErro(erro.message)
  } else if (erro instanceof TypeError && 'code' in erro && String(erro.code).startsWith('ERR_PARSE_ARGS')) {
    escreverErro(`Opção inválida: ${erro.message}`)
  } else if (process.env.BALY_DEPURAR === '1' && erro instanceof Error) {
    escreverErro(erro.stack ?? erro.message)
  } else {
    // Erros inesperados podem carregar dados sensíveis na mensagem: por padrão, só o tipo é exibido.
    const tipo = erro instanceof Error ? erro.name : 'desconhecido'
    escreverErro(`Erro inesperado (${tipo}). Rode de novo com BALY_DEPURAR=1 para ver os detalhes.`)
  }
  process.exitCode = 1
}
