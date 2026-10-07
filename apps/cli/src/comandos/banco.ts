import { parseArgs } from 'node:util'
import { carregarEnv } from '@baly/core/config'
import {
  conferirMigracao,
  conferirTeste,
  lerMigracoes,
  lerTestes,
  migracoesPendentes,
  montarEnsaio,
} from '../banco/arquivos.ts'
import type { ArquivoSql } from '../banco/arquivos.ts'
import { conectar, rodarTeste, versoesAplicadas } from '../banco/executor.ts'
import type { ResultadoDoArquivo } from '../banco/executor.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'

const recuar = (texto: string) =>
  texto
    .split('\n')
    .map((linha) => `      ${linha}`)
    .join('\n')

export function formatarTestes(resultados: readonly ResultadoDoArquivo[], ensaiadas: readonly string[]): string {
  const linhas: string[] = []
  if (ensaiadas.length > 0) {
    linhas.push('Ensaio: migrações ainda não aplicadas, rodadas dentro de cada teste e desfeitas no fim', '')
    linhas.push(...ensaiadas.map((caminho) => `  • ${caminho}`), '')
  }
  for (const r of resultados) {
    const total = r.planejados === null ? '' : ` (${String(r.passaram)} de ${String(r.planejados)}, ${String(r.ms)} ms)`
    linhas.push(`  ${r.ok ? '✓' : '✗'} ${r.arquivo}${total}`)
    if (r.erro !== undefined) linhas.push(recuar(r.erro))
    for (const falha of r.falhas) linhas.push(recuar(falha))
  }
  const testes = resultados.reduce((soma, r) => soma + r.passaram, 0)
  const comFalha = resultados.filter((r) => !r.ok).length
  linhas.push('')
  linhas.push(
    comFalha === 0
      ? `Banco: ${String(testes)} testes passaram em ${String(resultados.length)} arquivos.`
      : `Banco: ${String(comFalha)} de ${String(resultados.length)} arquivos com falha.`,
  )
  return linhas.join('\n')
}

function exigirEstrutura(arquivos: readonly ArquivoSql[], conferir: (sql: string) => string | null): void {
  for (const arquivo of arquivos) {
    const problema = conferir(arquivo.sql)
    if (problema !== null) throw new ErroDeUso(`${arquivo.caminho}: ${problema}`)
  }
}

const testar: Comando = {
  uso: 'banco testar [--ensaiar] [--json]',
  resumo: 'Roda os testes pgTAP no projeto ligado; --ensaiar inclui as migrações pendentes',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ensaiar: { type: 'boolean', default: false }, json: { type: 'boolean', default: false } },
    })

    const todos = await lerTestes(raiz)
    const testes =
      positionals.length === 0 ? todos : todos.filter((t) => positionals.some((p) => t.caminho.includes(p)))
    if (testes.length === 0) throw new ErroDeUso('Nenhum teste encontrado em supabase/tests.')
    exigirEstrutura(testes, conferirTeste)

    const sql = await conectar(raiz, carregarEnv().SUPABASE_DB_PASSWORD)
    try {
      const pendentes = migracoesPendentes(await lerMigracoes(raiz), await versoesAplicadas(sql))
      if (pendentes.length > 0 && !values.ensaiar) {
        throw new ErroDeUso(
          `Há ${String(pendentes.length)} migração(ões) ainda não aplicada(s). Use --ensaiar para testá-las sem ` +
            'aplicar, ou aplique com `pnpm supabase db push`.',
        )
      }
      exigirEstrutura(pendentes, conferirMigracao)

      // Um arquivo por vez, na mesma conexão: cada um abre a própria transação e a desfaz.
      const resultados: ResultadoDoArquivo[] = []
      for (const teste of testes) {
        resultados.push(await rodarTeste(sql, teste.caminho, montarEnsaio(pendentes, teste.sql)))
      }

      const ensaiadas = pendentes.map((m) => m.caminho)
      const ok = resultados.every((r) => r.ok)
      if (values.json) escreverJson({ ok, ensaiadas, arquivos: resultados })
      else escrever(formatarTestes(resultados, ensaiadas))
      return ok ? 0 : 1
    } finally {
      await sql.end({ timeout: 5 })
    }
  },
}

export const banco = { testar }
