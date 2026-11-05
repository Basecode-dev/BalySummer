/**
 * Onde os comandos `pnpm cli producao …` podem rodar (D37: a produção é alterada só pelo CI; nenhuma credencial de
 * produção existe nas máquinas da equipe). Só dentro do GitHub Actions, no workflow de produção da `main` (que pede a
 * aprovação do responsável no environment `producao`), e só contra o ref de `BALY_REF_PRODUCAO`, nunca o do dev.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import postgres from 'postgres'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { FonteDeEnv } from '@baly/core/config'
import type { Sql } from '../banco/executor.ts'
import { ErroDeUso } from '../saida.ts'

export interface AlvoDaProducao {
  readonly ref: string
}

/** Ref de projeto da Supabase: 20 letras minúsculas (a mesma regra da Supabase CLI para `project_id`). */
const REF = /^[a-z]{20}$/

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Confere o ambiente antes de qualquer conexão. As mensagens nunca trazem valores. */
export function exigirAlvoDaProducao(env: FonteDeEnv, workflow: string): AlvoDaProducao {
  if (env.GITHUB_ACTIONS !== 'true') {
    throw new ErroDeUso('Os comandos `producao` só rodam no GitHub Actions, pelo workflow de produção (D37).')
  }
  if (env.GITHUB_REF !== 'refs/heads/main') throw new ErroDeUso('Os comandos `producao` só rodam a partir da main.')
  const doWorkflow = new RegExp(`^[^/]+/[^/]+/${escaparRegex(workflow)}@refs/heads/main$`)
  if (!doWorkflow.test(env.GITHUB_WORKFLOW_REF ?? '')) throw new ErroDeUso(`Este comando só roda pelo ${workflow}.`)
  const ref = env.BALY_REF_PRODUCAO?.trim() ?? ''
  if (!REF.test(ref)) throw new ErroDeUso('BALY_REF_PRODUCAO vazia ou fora do formato (20 letras minúsculas).')
  if (ref === REF_DESENVOLVIMENTO) {
    throw new ErroDeUso('BALY_REF_PRODUCAO é o projeto de desenvolvimento (BalySummer): recusado (D37).')
  }
  return { ref }
}

/**
 * O pooler gravado pelo `supabase link` do workflow precisa ser o do ref de produção: usuário `postgres.<ref>` e host do
 * pooler da Supabase. Um link errado (outro projeto, o dev) recusa antes de conectar.
 */
export function exigirPoolerDaProducao(url: string, alvo: AlvoDaProducao): URL {
  let destino: URL
  try {
    destino = new URL(url.trim())
  } catch {
    throw new ErroDeUso('supabase/.temp/pooler-url não é uma URL válida: o passo `supabase link` rodou?')
  }
  const daProducao =
    ['postgresql:', 'postgres:'].includes(destino.protocol) &&
    alvo.ref !== REF_DESENVOLVIMENTO &&
    decodeURIComponent(destino.username) === `postgres.${alvo.ref}` &&
    destino.password === '' &&
    destino.hostname.endsWith('.pooler.supabase.com')
  if (!daProducao) {
    throw new ErroDeUso('O projeto ligado em supabase/.temp não é o de produção indicado em BALY_REF_PRODUCAO.')
  }
  return destino
}

/** Senha do banco da produção, só do environment do GitHub. A mensagem nunca traz o valor. */
export function senhaDoBanco(env: FonteDeEnv): string {
  const senha = env.SUPABASE_DB_PASSWORD ?? ''
  if (!/^\S+$/.test(senha)) throw new ErroDeUso('SUPABASE_DB_PASSWORD ausente no environment de produção.')
  return senha
}

/** Conexão única com o banco da produção, pelo pooler, com o certificado conferido contra `supabase/certs`. */
export async function conectarNaProducao(raiz: string, alvo: AlvoDaProducao, senha: string): Promise<Sql> {
  const [url, ca] = await Promise.all([
    readFile(join(raiz, 'supabase', '.temp', 'pooler-url'), 'utf8'),
    readFile(join(raiz, 'supabase', 'certs', 'prod-ca-2021.crt'), 'utf8'),
  ]).catch(() => {
    throw new ErroDeUso('Projeto não ligado ou certificado ausente: o passo `supabase link` rodou?')
  })
  const destino = exigirPoolerDaProducao(url, alvo)
  return postgres(destino.href, {
    max: 1,
    prepare: false,
    connect_timeout: 15,
    idle_timeout: 5,
    onnotice: () => undefined,
    password: senha,
    ssl: { ca, rejectUnauthorized: true },
  })
}
