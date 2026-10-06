import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Env } from '../config/env.ts'
import type { Verificacao } from './tipos.ts'

/** Região e versão do banco decididas no BRIEFING (D1, D20). */
const REGIAO = 'sa-east-1'
const POSTGRES_MAJOR = '17'
const TEMPO_LIMITE_MS = 8000

export type Buscar = typeof fetch

/** Devolve `null` quando a chave foi aceita, ou o status HTTP da recusa (0 = sem resposta). */
export type TestarChaveSecreta = (url: string, chaveSecreta: string) => Promise<number | null>

export interface DependenciasDeRede {
  readonly buscar: Buscar
  readonly testarChaveSecreta: TestarChaveSecreta
}

const testarChaveSecretaNoAuth: TestarChaveSecreta = async (url, chaveSecreta) => {
  const cliente = createClient(url, chaveSecreta, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (entrada, init) => fetch(entrada, { ...init, signal: AbortSignal.timeout(TEMPO_LIMITE_MS) }) },
  })
  const { error } = await cliente.auth.admin.listUsers({ page: 1, perPage: 1 })
  return error === null ? null : (error.status ?? 0)
}

export const dependenciasDeRedeReais: DependenciasDeRede = {
  buscar: fetch,
  testarChaveSecreta: testarChaveSecretaNoAuth,
}

/** Status HTTP da resposta, ou 0 quando não houve resposta (rede, DNS, tempo esgotado). */
async function statusDe(buscar: Buscar, url: string, cabecalhos: Record<string, string>): Promise<Response | 0> {
  try {
    return await buscar(url, { headers: cabecalhos, signal: AbortSignal.timeout(TEMPO_LIMITE_MS) })
  } catch {
    return 0
  }
}

function recusa(status: number): string {
  return status === 0 ? 'sem resposta (rede ou tempo esgotado)' : `recusada (HTTP ${String(status)})`
}

export async function verificarChavePublicavel(env: Env, buscar: Buscar): Promise<Verificacao> {
  const base = { id: 'supabase-publicavel', grupo: 'Supabase', titulo: 'API com a chave publicável' } as const
  const resposta = await statusDe(buscar, `${env.SUPABASE_URL}/auth/v1/settings`, {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
  })
  if (resposta !== 0 && resposta.ok) return { ...base, estado: 'ok' }
  return { ...base, estado: 'falha', detalhe: recusa(resposta === 0 ? 0 : resposta.status) }
}

export async function verificarChaveSecreta(env: Env, testar: TestarChaveSecreta): Promise<Verificacao> {
  const base = { id: 'supabase-secreta', grupo: 'Supabase', titulo: 'Auth com a chave secreta' } as const
  let status: number | null
  try {
    status = await testar(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
  } catch {
    status = 0
  }
  if (status === null) return { ...base, estado: 'ok' }
  return { ...base, estado: 'falha', detalhe: recusa(status) }
}

const ProjetoSchema = z.object({
  region: z.string(),
  status: z.string(),
  database: z.object({ postgres_engine: z.string().optional(), version: z.string().optional() }).optional(),
})

/** Consulta a API de gestão com o token pessoal: confirma o token, a região e a versão do Postgres. */
export async function verificarProjeto(env: Env, buscar: Buscar): Promise<Verificacao[]> {
  const token = { id: 'supabase-token', grupo: 'Supabase', titulo: 'API de gestão com o token de acesso' } as const
  const resposta = await statusDe(buscar, `https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}`, {
    Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
  })
  if (resposta === 0 || !resposta.ok) {
    return [{ ...token, estado: 'falha', detalhe: recusa(resposta === 0 ? 0 : resposta.status) }]
  }

  const projeto = ProjetoSchema.safeParse(await resposta.json().catch(() => null))
  if (!projeto.success) return [{ ...token, estado: 'falha', detalhe: 'resposta em formato inesperado' }]

  const { region, status, database } = projeto.data
  const postgres = database?.postgres_engine ?? database?.version?.split('.')[0] ?? 'desconhecida'
  return [
    { ...token, estado: 'ok' },
    {
      id: 'supabase-estado',
      grupo: 'Supabase',
      titulo: 'Projeto ativo',
      ...(status === 'ACTIVE_HEALTHY' ? { estado: 'ok' } : { estado: 'falha', detalhe: `estado atual: ${status}` }),
    },
    {
      id: 'supabase-regiao',
      grupo: 'Supabase',
      titulo: `Região ${region}`,
      ...(region === REGIAO ? { estado: 'ok' } : { estado: 'falha', detalhe: `o projeto precisa estar em ${REGIAO}` }),
    },
    {
      id: 'supabase-postgres',
      grupo: 'Supabase',
      titulo: `Postgres ${postgres}`,
      ...(postgres === POSTGRES_MAJOR
        ? { estado: 'ok' }
        : { estado: 'falha', detalhe: `o projeto usa o Postgres ${POSTGRES_MAJOR}` }),
    },
  ]
}
