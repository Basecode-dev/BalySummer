import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { arquivoDeAmbiente, REF_DESENVOLVIMENTO } from '../config/env.ts'
import type { ArquivoDeAmbiente, FonteDeEnv } from '../config/env.ts'
import type { Verificacao } from './tipos.ts'

async function lerTexto(caminho: string): Promise<string | null> {
  try {
    return await readFile(caminho, 'utf8')
  } catch {
    return null
  }
}

/** Só confere que é um arquivo: o conteúdo (credenciais) não é lido aqui. */
async function ehArquivo(caminho: string): Promise<boolean> {
  try {
    return (await stat(caminho)).isFile()
  } catch {
    return false
  }
}

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown
  } catch {
    return null
  }
}

/** Código de saída de `git check-ignore -q`: 0 = ignorado, 1 = não ignorado, null = o git não pôde responder. */
function gitCheckIgnore(raiz: string, arquivo: string): Promise<number | null> {
  return new Promise((resolver) => {
    execFile('git', ['check-ignore', '-q', arquivo], { cwd: raiz, windowsHide: true }, (erro) => {
      if (erro === null) resolver(0)
      else resolver(typeof erro.code === 'number' ? erro.code : null)
    })
  })
}

export async function verificarEnvLocalIgnorado(raiz: string): Promise<Verificacao> {
  const base = { id: 'gitignore', grupo: 'Arquivo .env.local', titulo: '.env.local fora do Git' } as const
  const codigo = await gitCheckIgnore(raiz, '.env.local')
  if (codigo === 0) return { ...base, estado: 'ok' }
  if (codigo === 1) return { ...base, estado: 'falha', detalhe: 'o .env.local não está coberto pelo .gitignore' }
  return { ...base, estado: 'falha', detalhe: 'não foi possível consultar o git nesta pasta' }
}

/**
 * O arquivo de onde a CLI lê as credenciais, pela mesma regra dela (`arquivoDeAmbiente`): o indicado em
 * `BALY_ENV_FILE` (obrigatório quando indicado; é o caso das worktrees, que não têm `.env.local`) ou o `.env.local`
 * da raiz. O caminho não aparece no resultado: pode trazer o nome do usuário da máquina.
 */
export async function verificarArquivoDeAmbiente(raiz: string, fonte: FonteDeEnv): Promise<Verificacao> {
  const base = { id: 'env-arquivo', grupo: 'Arquivo .env.local' } as const
  let arquivo: ArquivoDeAmbiente
  try {
    arquivo = arquivoDeAmbiente(raiz, fonte)
  } catch {
    return { ...base, titulo: 'BALY_ENV_FILE', estado: 'falha', detalhe: 'precisa ser um caminho absoluto' }
  }

  const existe = await ehArquivo(arquivo.caminho)
  if (arquivo.explicito) {
    const titulo = 'Arquivo indicado em BALY_ENV_FILE existe'
    if (existe) return { ...base, titulo, estado: 'ok' }
    return { ...base, titulo, estado: 'falha', detalhe: 'não encontrado: confira o caminho em BALY_ENV_FILE' }
  }
  const titulo = '.env.local existe'
  if (existe) return { ...base, titulo, estado: 'ok' }
  return {
    ...base,
    titulo,
    estado: 'falha',
    detalhe: 'crie o arquivo na raiz do projeto (GUIA-MANUAL §4.4) ou, numa worktree, indique-o em BALY_ENV_FILE',
  }
}

const PacoteSchema = z.object({ version: z.string() })

export async function verificarCliSupabase(raiz: string): Promise<Verificacao> {
  const base = { id: 'supabase-cli', grupo: 'Ferramentas' } as const
  const texto = await lerTexto(join(raiz, 'node_modules', 'supabase', 'package.json'))
  const pacote = PacoteSchema.safeParse(texto === null ? null : lerJson(texto))
  if (pacote.success) return { ...base, titulo: `Supabase CLI ${pacote.data.version}`, estado: 'ok' }
  return { ...base, titulo: 'Supabase CLI', estado: 'falha', detalhe: 'não instalada: rode `pnpm install`' }
}

/**
 * O `supabase link` grava em `supabase/.temp` o ref do projeto ligado (`project-ref`) e o endereço do pooler
 * (`pooler-url`), que `banco testar`, os ataques e a matriz leem. A pasta fica fora do Git: uma worktree nasce sem
 * ela (P-050), e o detalhe diz como ligar. Nenhum valor do arquivo de ambiente aparece no resultado: o comando traz o
 * ref por extenso só quando é o do dev (`REF_DESENVOLVIMENTO`, que já está no código); o conteúdo do `pooler-url`
 * (host e usuário do banco) também não aparece.
 */
export async function verificarProjetoLigado(raiz: string, ref: string): Promise<Verificacao> {
  const base = { id: 'supabase-link', grupo: 'Supabase', titulo: 'Supabase CLI ligada ao projeto' } as const
  const temp = join(raiz, 'supabase', '.temp')
  const [projeto, pooler, numaWorktree] = await Promise.all([
    lerTexto(join(temp, 'project-ref')),
    lerTexto(join(temp, 'pooler-url')),
    // Numa worktree, o `.git` é um arquivo que aponta para o repositório principal.
    ehArquivo(join(raiz, '.git')),
  ])
  const refDoComando = ref === REF_DESENVOLVIMENTO ? REF_DESENVOLVIMENTO : '<SUPABASE_PROJECT_REF>'
  const comoLigar =
    `rode \`pnpm supabase link --project-ref ${refDoComando}\`` +
    (numaWorktree ? ' ou copie a pasta `supabase/.temp` do checkout principal (fica fora do Git)' : '')

  const ligado = projeto?.trim() ?? ''
  if (ligado === '') {
    const onde = numaWorktree ? 'ainda não ligada nesta worktree' : 'ainda não ligada'
    return { ...base, estado: 'falha', detalhe: `${onde}: ${comoLigar}` }
  }
  if (ligado !== ref) {
    return {
      ...base,
      estado: 'falha',
      detalhe: `ligada a outro projeto, diferente do SUPABASE_PROJECT_REF: ${comoLigar}`,
    }
  }
  if (pooler === null || !URL.canParse(pooler.trim())) {
    return {
      ...base,
      estado: 'falha',
      detalhe: `ligada, mas sem um \`pooler-url\` válido (lido por \`banco testar\` e pela matriz): ${comoLigar}`,
    }
  }
  return { ...base, estado: 'ok' }
}

const McpSchema = z.object({
  mcpServers: z.record(z.string(), z.object({ url: z.string().optional() })),
})

/**
 * O `.mcp.json` é opcional: sem ele, o acesso do Claude ao banco é pelo conector do app, que a CLI não enxerga.
 * Quando existe, precisa estar restrito ao projeto certo (`?project_ref=`).
 */
export async function verificarMcp(raiz: string, ref: string | undefined): Promise<Verificacao> {
  const base = { id: 'mcp', grupo: 'Claude Code', titulo: 'MCP do Supabase' } as const
  const texto = await lerTexto(join(raiz, '.mcp.json'))
  if (texto === null) {
    return {
      ...base,
      estado: 'aviso',
      detalhe: 'sem .mcp.json: o acesso é pelo conector do app, conferido pelo Claude',
    }
  }
  const mcp = McpSchema.safeParse(lerJson(texto))
  if (!mcp.success) return { ...base, estado: 'falha', detalhe: '.mcp.json com formato inesperado' }

  const urls = Object.values(mcp.data.mcpServers).flatMap((servidor) =>
    servidor.url === undefined ? [] : [servidor.url],
  )
  const doSupabase = urls.filter((url) => url.startsWith('https://mcp.supabase.com/'))
  if (doSupabase.length === 0) return { ...base, estado: 'aviso', detalhe: '.mcp.json sem servidor do Supabase' }
  if (ref !== undefined && doSupabase.every((url) => new URL(url).searchParams.get('project_ref') === ref)) {
    return { ...base, estado: 'ok', detalhe: 'restrito a este projeto' }
  }
  return { ...base, estado: 'falha', detalhe: 'o servidor do Supabase não está restrito a este projeto (project_ref)' }
}
