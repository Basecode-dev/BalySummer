import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Verificacao } from './tipos.ts'

async function lerTexto(caminho: string): Promise<string | null> {
  try {
    return await readFile(caminho, 'utf8')
  } catch {
    return null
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

export async function verificarEnvLocalExiste(raiz: string): Promise<Verificacao> {
  const base = { id: 'env-arquivo', grupo: 'Arquivo .env.local', titulo: '.env.local existe' } as const
  const texto = await lerTexto(join(raiz, '.env.local'))
  if (texto !== null) return { ...base, estado: 'ok' }
  return { ...base, estado: 'falha', detalhe: 'crie o arquivo na raiz do projeto (GUIA-MANUAL §4.4)' }
}

const PacoteSchema = z.object({ version: z.string() })

export async function verificarCliSupabase(raiz: string): Promise<Verificacao> {
  const base = { id: 'supabase-cli', grupo: 'Ferramentas' } as const
  const texto = await lerTexto(join(raiz, 'node_modules', 'supabase', 'package.json'))
  const pacote = PacoteSchema.safeParse(texto === null ? null : lerJson(texto))
  if (pacote.success) return { ...base, titulo: `Supabase CLI ${pacote.data.version}`, estado: 'ok' }
  return { ...base, titulo: 'Supabase CLI', estado: 'falha', detalhe: 'não instalada: rode `pnpm install`' }
}

/** O `supabase link` grava o ref do projeto ligado em `supabase/.temp/project-ref`. */
export async function verificarProjetoLigado(raiz: string, ref: string): Promise<Verificacao> {
  const base = { id: 'supabase-link', grupo: 'Supabase', titulo: 'Supabase CLI ligada ao projeto' } as const
  const ligado = (await lerTexto(join(raiz, 'supabase', '.temp', 'project-ref')))?.trim()
  if (ligado === ref) return { ...base, estado: 'ok' }
  if (ligado === undefined || ligado === '') {
    return { ...base, estado: 'falha', detalhe: 'ainda não ligada: rode `pnpm supabase link`' }
  }
  return { ...base, estado: 'falha', detalhe: 'ligada a outro projeto, diferente do SUPABASE_PROJECT_REF' }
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
