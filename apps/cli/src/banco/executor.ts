import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import postgres from 'postgres'
import { carregarEnv } from '@baly/core/config'
import type { FonteDeEnv } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'
import { destinoDoBanco, exigirLoopback, exigirPoolerDoDesenvolvimento } from './destino.ts'
import { interpretarTap } from './tap.ts'

export type Sql = postgres.Sql

export interface OpcoesDeConexao {
  /** Conexões simultâneas. Acima de 1, usa o pooler em modo transação (o modo sessão tem poucas vagas). */
  readonly conexoes?: number
  /**
   * Banco local do CI (`supabase db start`), sem TLS. Só é aceito em loopback (127.0.0.1, localhost ou ::1): fora
   * dali, a conexão é sempre a do projeto ligado, com o certificado conferido.
   */
  readonly urlLocal?: string | undefined
}

/**
 * Conexão escolhida pelo ambiente (`destinoDoBanco`): a pilha local com `BALY_MODO=local` (ou `BALY_DB_URL`), senão o
 * projeto ligado com a senha do arquivo de ambiente.
 */
export async function conectarPeloAmbiente(raiz: string, env: FonteDeEnv, conexoes = 1): Promise<Sql> {
  const destino = destinoDoBanco(env)
  if (destino.modo === 'local') return conectar(raiz, '', { conexoes, urlLocal: destino.url })
  return conectar(raiz, carregarEnv(env).SUPABASE_DB_PASSWORD, { conexoes })
}

/**
 * Conexão com o banco do projeto ligado, pelo pooler. Só o projeto de desenvolvimento é aceito
 * (`exigirPoolerDoDesenvolvimento`). O certificado do servidor é conferido contra a autoridade da Supabase guardada em
 * `supabase/certs` (a mesma do repositório oficial da Supabase CLI).
 */
export async function conectar(raiz: string, senha: string, opcoes: OpcoesDeConexao = {}): Promise<Sql> {
  const conexoes = opcoes.conexoes ?? 1
  const comuns = { max: conexoes, prepare: false, connect_timeout: 15, idle_timeout: 5, onnotice: () => undefined }

  if (opcoes.urlLocal !== undefined) {
    exigirLoopback(opcoes.urlLocal, 'BALY_DB_URL', ['postgresql:', 'postgres:'])
    return postgres(opcoes.urlLocal, comuns)
  }

  const [url, ca] = await Promise.all([
    readFile(join(raiz, 'supabase', '.temp', 'pooler-url'), 'utf8'),
    readFile(join(raiz, 'supabase', 'certs', 'prod-ca-2021.crt'), 'utf8'),
  ]).catch(() => {
    throw new ErroDeUso('Projeto não ligado ou certificado ausente: rode `pnpm cli diagnostico`.')
  })
  const destino = exigirPoolerDoDesenvolvimento(url)
  if (conexoes > 1) destino.port = '6543'
  return postgres(destino.href, { ...comuns, password: senha, ssl: { ca, rejectUnauthorized: true } })
}

/** Migrações já registradas no banco. Antes do primeiro `db push`, a tabela de controle ainda não existe. */
export async function versoesAplicadas(sql: Sql): Promise<string[]> {
  try {
    const linhas = await sql.unsafe('select version from supabase_migrations.schema_migrations order by version')
    return linhas.map((linha) => String(linha.version))
  } catch (erro) {
    if (erro instanceof postgres.PostgresError && ['42P01', '3F000'].includes(erro.code)) return []
    throw erro
  }
}

/** Primeira coluna de cada linha devolvida por cada comando do texto: é onde o pgTAP escreve. */
function linhasDeTexto(resultado: unknown): string[] {
  const lista: unknown[] = Array.isArray(resultado) ? resultado : []
  const conjuntos = lista.every((item) => Array.isArray(item)) ? lista : [lista]
  return conjuntos.flatMap((conjunto) =>
    (Array.isArray(conjunto) ? conjunto : []).flatMap((linha: unknown) => {
      const valor = typeof linha === 'object' && linha !== null ? (Object.values(linha) as unknown[])[0] : undefined
      return typeof valor === 'string' ? valor.split('\n') : []
    }),
  )
}

function descreverErro(erro: unknown): string {
  if (!(erro instanceof postgres.PostgresError)) return erro instanceof Error ? erro.message : 'erro desconhecido'
  const partes = [`${erro.message} (código ${erro.code})`]
  if (erro.detail) partes.push(erro.detail)
  if (erro.where) partes.push(erro.where)
  return partes.join('\n')
}

export interface ResultadoDoArquivo {
  readonly arquivo: string
  readonly ok: boolean
  readonly planejados: number | null
  readonly passaram: number
  readonly falhas: readonly string[]
  /** Erro de SQL que interrompeu o arquivo, se houve. */
  readonly erro?: string
  readonly ms: number
}

/** Roda um arquivo de teste (já conferido: abre com `begin;` e termina com `rollback;`) e interpreta o resultado. */
export async function rodarTeste(sql: Sql, arquivo: string, texto: string): Promise<ResultadoDoArquivo> {
  const inicio = performance.now()
  try {
    const tap = interpretarTap(linhasDeTexto(await sql.unsafe(texto).simple()))
    return { arquivo, ...tap, ms: Math.round(performance.now() - inicio) }
  } catch (erro) {
    return {
      arquivo,
      ok: false,
      planejados: null,
      passaram: 0,
      falhas: [],
      erro: descreverErro(erro),
      ms: Math.round(performance.now() - inicio),
    }
  } finally {
    // Um erro no meio deixa a transação aberta e abortada: sempre desfaz antes do próximo arquivo. Se a própria
    // conexão caiu, não há o que desfazer (o servidor já desfez) e o resultado acima é o que importa.
    await sql
      .unsafe('rollback')
      .simple()
      .catch(() => undefined)
  }
}
