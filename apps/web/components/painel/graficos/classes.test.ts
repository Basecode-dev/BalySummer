import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * Os gráficos do Resumo usam as classes do próprio CSS Module pelo nome (`gx('grafico grafico--baixo')`): um nome que
 * não existe no módulo some sem aviso. Como o `colega.test.ts` faz com o `px(…)`, aqui todo nome escrito numa string
 * dentro de `gx(…)` nos componentes desta pasta e na página do Resumo precisa existir em `graficos.module.css`.
 */
const PASTA = import.meta.dirname
const PAGINA = join(PASTA, '..', '..', '..', 'app', 'admin', '(painel)', 'resumo', 'page.tsx')

function classesDoCss(): Set<string> {
  const css = readFileSync(join(PASTA, 'graficos.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1] ?? ''))
}

function nomesUsados(fonte: string): string[] {
  const nomes: string[] = []
  for (const chamada of fonte.matchAll(/\bgx\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
    const argumentos = chamada[1] ?? ''
    for (const literal of argumentos.matchAll(/'([^']*)'/g)) {
      // Comparação (`x === 'a' && 'nome'`): o texto comparado não é classe.
      if (/[=!]=\s*$/.test(argumentos.slice(0, literal.index))) continue
      nomes.push(...(literal[1] ?? '').split(' ').filter((n) => n !== ''))
    }
  }
  return nomes
}

describe('classes dos gráficos do Resumo', () => {
  test('toda classe usada em gx(…) existe no graficos.module.css', () => {
    const existentes = classesDoCss()
    const arquivos = [
      ...readdirSync(PASTA)
        .filter((nome) => nome.endsWith('.tsx'))
        .map((nome) => join(PASTA, nome)),
      PAGINA,
    ]
    const usados = arquivos.flatMap((arquivo) => nomesUsados(readFileSync(arquivo, 'utf8')))
    expect(usados.length).toBeGreaterThan(0)
    expect(usados.filter((nome) => !existentes.has(nome))).toEqual([])
  })
})
