/**
 * Atalho `pnpm supabase <argumentos>`: roda a Supabase CLI do projeto com as credenciais do `.env.local` (ou do
 * arquivo indicado em `BALY_ENV_FILE`, para rodar de uma worktree).
 *
 * A CLI recebe só as duas variáveis de que precisa (token de acesso e senha do banco). As demais chaves do
 * `.env.local` não são repassadas ao processo filho.
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { arquivoDeAmbiente } from '../packages/core/src/config/env.ts'

const RAIZ = resolve(import.meta.dirname, '..')
const CLI = resolve(RAIZ, 'node_modules', 'supabase', 'dist', 'supabase.js')
const REPASSADAS = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD'] as const

function credenciais(): Record<string, string> {
  const arquivo = arquivoDeAmbiente(RAIZ)
  let local: NodeJS.Dict<string>
  try {
    local = parseEnv(readFileSync(arquivo.caminho, 'utf8'))
  } catch {
    if (arquivo.explicito) throw new Error('Não foi possível ler o arquivo indicado em BALY_ENV_FILE.')
    return {}
  }
  const resultado: Record<string, string> = {}
  for (const nome of REPASSADAS) {
    const valor = local[nome]
    if (valor !== undefined && valor !== '') resultado[nome] = valor
  }
  return resultado
}

const filho = spawn(process.execPath, [CLI, ...process.argv.slice(2)], {
  cwd: RAIZ,
  stdio: 'inherit',
  env: { ...process.env, ...credenciais() },
})
filho.on('error', () => {
  process.stderr.write('Não foi possível iniciar a Supabase CLI: rode `pnpm install`.\n')
  process.exitCode = 1
})
filho.on('exit', (codigo) => {
  process.exitCode = codigo ?? 1
})
