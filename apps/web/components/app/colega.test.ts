import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { classesDo } from './classesDo.ts'

/**
 * A marcação portada usa as classes do colega pelo nome (`cx('cartao pilha')`, `px('tabela-cartao')`): um nome que
 * não existe no CSS Module some sem aviso. Aqui, todo nome escrito numa string dentro de `cx(…)`/`px(…)` nas telas
 * precisa existir no módulo de cada área (o `app.css` do colega em `/app`; `app.css` + `admin.css` no painel).
 */
const RAIZ = join(import.meta.dirname, '..', '..')

function classesDoCss(arquivo: string): Set<string> {
  const css = readFileSync(join(RAIZ, arquivo), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1] ?? ''))
}

function arquivosTsx(pasta: string): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(join(RAIZ, pasta))) {
    const caminho = join(pasta, nome)
    if (statSync(join(RAIZ, caminho)).isDirectory()) saida.push(...arquivosTsx(caminho))
    else if (nome.endsWith('.tsx')) saida.push(caminho)
  }
  return saida
}

/** Os nomes de classe nas strings de cada chamada `fn(…)` (inclusive nas condições: `x && 'nome'`). */
function nomesUsados(fonte: string, fn: 'cx' | 'px'): string[] {
  const nomes: string[] = []
  for (const chamada of fonte.matchAll(new RegExp(`\\b${fn}\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)`, 'g'))) {
    const argumentos = chamada[1] ?? ''
    for (const literal of argumentos.matchAll(/'([^']*)'/g)) {
      const conteudo = literal[1] ?? ''
      // Comparação (`status === 'aprovado' && 'pts--mais'`): o texto comparado não é classe.
      if (/[=!]=\s*$/.test(argumentos.slice(0, literal.index))) continue
      // `aviso--${tipo}` e afins não são nomes literais.
      if (conteudo.includes('${')) continue
      nomes.push(...conteudo.split(' ').filter((n) => n !== ''))
    }
  }
  return nomes
}

function faltando(pastas: readonly string[], fn: 'cx' | 'px', css: string): string[] {
  const existentes = classesDoCss(css)
  const ausentes: string[] = []
  for (const pasta of pastas) {
    for (const arquivo of arquivosTsx(pasta)) {
      for (const nome of nomesUsados(readFileSync(join(RAIZ, arquivo), 'utf8'), fn)) {
        if (!existentes.has(nome)) ausentes.push(`${relative(RAIZ, join(RAIZ, arquivo))}: ${nome}`)
      }
    }
  }
  return ausentes
}

describe('classes do colega', () => {
  test('área do participante: toda classe usada existe no app.css portado', () => {
    expect(
      faltando(
        ['app/app', 'components/app', 'components/cupom', 'components/premios'],
        'cx',
        'components/app/colega.module.css',
      ),
    ).toEqual([])
  })

  test('painel: toda classe usada existe no app.css + admin.css portados', () => {
    expect(
      faltando(['app/admin', 'components/painel', 'components/moderacao'], 'px', 'components/painel/colega.module.css'),
    ).toEqual([])
  })

  test('classesDo: nomes do módulo, condições falsas somem, nome desconhecido some', () => {
    const cx = classesDo({ botao: 'a_botao', 'botao--peq': 'a_peq' })
    expect(cx('botao botao--peq')).toBe('a_botao a_peq')
    expect(cx('botao', false, null, undefined, 'botao--peq')).toBe('a_botao a_peq')
    expect(cx('nao-existe botao')).toBe('a_botao')
    expect(cx('')).toBe('')
  })

  test('as variáveis e as fontes do colega estão no módulo (Montserrat 400 e 600, mesmas cores)', () => {
    // O Prettier troca as aspas duplas por simples no CSS: o teste compara sem as aspas.
    const css = readFileSync(join(RAIZ, 'components/app/colega.module.css'), 'utf8').replace(/['"]/g, '')
    expect(css).toMatch(/font-family: Montserrat;\s*src: url\(\/fonts\/montserrat-400\.woff2\)/)
    expect(css).toMatch(/font-family: Montserrat;\s*src: url\(\/fonts\/montserrat-600\.woff2\)/)
    expect(css).toContain('--fonte: Montserrat, system-ui, -apple-system, Segoe UI, sans-serif;')
    expect(css).toContain('--azul: #005da9;')
    expect(css).toContain('--fundo: #f6f4ea;')
    const painel = readFileSync(join(RAIZ, 'components/painel/colega.module.css'), 'utf8').replace(/['"]/g, '')
    expect(painel).toContain('.painel__grade')
    expect(painel).toContain('--fonte: Montserrat, system-ui, -apple-system, Segoe UI, sans-serif;')
  })
})
