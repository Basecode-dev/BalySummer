import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { classesDo } from './classesDoColega.ts'
import { diaEmSaoPaulo, formatarDia, montarDatas } from './datas.ts'
import { relogio } from './relogio.ts'

/**
 * A marcação portada usa as classes do colega pelo nome (`cx('cta-svg cta-svg--nav')`): um nome que não existe no CSS
 * Module some em silêncio. Este teste lê os arquivos do site e confere que todo nome usado existe no CSS.
 */
const AQUI = import.meta.dirname
const APP = join(AQUI, '..', '..', 'app')

function classesDoCss(arquivo: string): Set<string> {
  const css = readFileSync(join(AQUI, arquivo), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  // Só seletores (fora de url(...) e de valores): nomes depois de um ponto que não é número.
  const semUrls = css.replace(/url\([^)]*\)/g, '')
  return new Set([...semUrls.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1] ?? ''))
}

function arquivosTsx(pasta: string): string[] {
  return readdirSync(pasta, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => join(pasta, f))
}

function nomesUsados(funcao: 'cx' | 'ax'): Map<string, string> {
  const usados = new Map<string, string>()
  const arquivos = [...arquivosTsx(AQUI), ...arquivosTsx(join(APP, '(site)')), ...arquivosTsx(join(APP, '(acesso)'))]
  for (const arquivo of arquivos) {
    const fonte = readFileSync(arquivo, 'utf8')
    for (const m of fonte.matchAll(new RegExp(`\\b${funcao}\\('([^']*)'\\)`, 'g'))) {
      for (const nome of (m[1] ?? '').split(' ')) if (nome !== '') usados.set(nome, arquivo)
    }
  }
  return usados
}

describe('classes do colega nos CSS Modules', () => {
  test.each([
    ['cx', 'paginas.module.css'],
    ['ax', 'acesso.module.css'],
  ] as const)('todo nome usado em %s(...) existe em %s', (funcao, css) => {
    const existentes = classesDoCss(css)
    const usados = nomesUsados(funcao)
    expect(usados.size).toBeGreaterThan(10)
    const faltando = [...usados].filter(([nome]) => !existentes.has(nome)).map(([nome, onde]) => `${nome} (${onde})`)
    expect(faltando).toStrictEqual([])
  })

  test('classesDo junta os nomes do módulo e ignora os que não existem', () => {
    const cx = classesDo({ 'cta-svg': 'a1', 'cta-svg--nav': 'b2' })
    expect(cx('cta-svg cta-svg--nav')).toBe('a1 b2')
    expect(cx('cta-svg  inexistente')).toBe('a1')
    expect(cx('')).toBe('')
  })
})

describe('datas do regras nos lugares marcados pelo colega', () => {
  const reserva = { inicio: '05/11/2026', fim: '28/02/2027', cadastroFim: '28/02/2027' }

  test('dia AAAA-MM-DD em DD/MM/AAAA', () => {
    expect(formatarDia('2026-11-05')).toBe('05/11/2026')
    expect(formatarDia('05/11/2026')).toBeNull()
  })

  test('fim do cadastro no dia de São Paulo (23h59 de 28/02 é 02h59 de 01/03 em UTC)', () => {
    expect(diaEmSaoPaulo('2027-03-01T02:59:00Z')).toBe('28/02/2027')
    expect(diaEmSaoPaulo('não é data')).toBeNull()
  })

  test('sem a leitura (ou com campo inválido), as datas do regulamento', () => {
    expect(montarDatas(null, reserva)).toBe(reserva)
    expect(
      montarDatas({ compras_inicio: '2026-11-05', compras_fim: 'x', cadastro_fim: '2027-03-01T02:59:00Z' }, reserva),
    ).toStrictEqual({ inicio: '05/11/2026', fim: '28/02/2027', cadastroFim: '28/02/2027' })
  })
})

describe('contagem do bloqueio como no mockup', () => {
  test('m:ss', () => {
    expect(relogio(872)).toBe('14:32')
    expect(relogio(59.2)).toBe('1:00')
    expect(relogio(5)).toBe('0:05')
    expect(relogio(-3)).toBe('0:00')
  })

  test('S-30 (P-382): com 1 hora ou mais, h:mm:ss (a espera do limite do dia), ainda arredondando para cima', () => {
    expect(relogio(3600)).toBe('1:00:00')
    expect(relogio(3599.2)).toBe('1:00:00')
    expect(relogio(43_000)).toBe('11:56:40')
    expect(relogio(50_399)).toBe('13:59:59')
    expect(relogio(3599)).toBe('59:59')
  })
})
