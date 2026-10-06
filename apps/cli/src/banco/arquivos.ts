import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface ArquivoSql {
  /** Caminho relativo à raiz do repositório, com barras normais. */
  readonly caminho: string
  readonly sql: string
}

async function arquivosSql(raiz: string, pasta: string): Promise<ArquivoSql[]> {
  let nomes: string[]
  try {
    nomes = (await readdir(join(raiz, pasta), { recursive: true })).filter((nome) => nome.endsWith('.sql'))
  } catch {
    return []
  }
  const ordenados = nomes.map((nome) => nome.replaceAll('\\', '/')).sort()
  return Promise.all(
    ordenados.map(async (nome) => ({
      caminho: `${pasta}/${nome}`,
      sql: await readFile(join(raiz, pasta, nome), 'utf8'),
    })),
  )
}

export const lerTestes = (raiz: string) => arquivosSql(raiz, 'supabase/tests')
export const lerMigracoes = (raiz: string) => arquivosSql(raiz, 'supabase/migrations')

/** Tira comentários para as conferências de estrutura. Não é um analisador de SQL: serve só para achar comandos. */
function semComentarios(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '')
}

// `begin` de bloco PL/pgSQL não casa (não é seguido de `;`). `end;` fica de fora porque fecha blocos PL/pgSQL.
const CONTROLE_DE_TRANSACAO = /(?:^|;)\s*(begin|commit|rollback|start\s+transaction)\s*;/i

/**
 * Um teste só pode rodar contra o banco do projeto se for desfeito por inteiro: precisa abrir com `begin;`, fechar
 * com `rollback;` e não confirmar nada no meio. Devolve o problema encontrado, ou `null` se estiver certo.
 */
export function conferirTeste(sql: string): string | null {
  const limpo = semComentarios(sql).trim()
  if (!/^begin\s*;/i.test(limpo)) return 'o teste precisa começar com `begin;`'
  if (!/;\s*rollback\s*;$/i.test(limpo)) return 'o teste precisa terminar com `rollback;`'
  const miolo = limpo.replace(/^begin\s*;/i, '').replace(/rollback\s*;$/i, '')
  if (CONTROLE_DE_TRANSACAO.test(miolo)) return 'o teste não pode abrir, confirmar ou desfazer transação no meio'
  return null
}

/** Migração é aplicada dentro de uma transação pela ferramenta: não pode controlar transação por conta própria. */
export function conferirMigracao(sql: string): string | null {
  return CONTROLE_DE_TRANSACAO.test(semComentarios(sql))
    ? 'a migração não pode conter `begin;`, `commit;` ou `rollback;`'
    : null
}

/** A versão é o prefixo numérico do nome do arquivo (`20261006120000_fundacao.sql`). */
export function versaoDaMigracao(caminho: string): string | null {
  return /(?:^|\/)(\d{14})_[^/]+\.sql$/.exec(caminho)?.[1] ?? null
}

export function migracoesPendentes(migracoes: readonly ArquivoSql[], aplicadas: readonly string[]): ArquivoSql[] {
  return migracoes.filter((m) => {
    const versao = versaoDaMigracao(m.caminho)
    return versao !== null && !aplicadas.includes(versao)
  })
}

/** Texto enviado ao banco para ensaiar: as migrações pendentes entram na mesma transação que o teste desfaz. */
export function montarEnsaio(pendentes: readonly ArquivoSql[], teste: string): string {
  if (pendentes.length === 0) return teste
  const corpo = teste.replace(/^(\s*(?:--.*\n|\/\*[\s\S]*?\*\/\s*)*)begin\s*;/i, '$1')
  return ['begin;', ...pendentes.map((m) => `-- ${m.caminho}\n${m.sql}`), corpo].join('\n')
}
