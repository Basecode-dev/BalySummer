import { describe, expect, test, vi } from 'vitest'
import { px } from '@/components/painel/colega'
import { imprimirSecao } from './BotaoImprimir.tsx'
import { gx } from './classes.ts'

/**
 * S-28: o "Imprimir ou salvar em PDF" da seção Estoque por item põe uma cópia da seção direto no <body> (dentro da
 * `.raiz`, para as cores), marca o <body> (o CSS esconde o resto no papel) e desfaz tudo depois da impressão. Sem DOM
 * nos testes: um documento mínimo, só com o que a função usa.
 */
class Elemento {
  className = ''
  readonly filhos: unknown[] = []
  pai: Elemento | null = null
  readonly marcas = new Set<string>()
  readonly classList = {
    add: (c: string) => this.marcas.add(c),
    remove: (c: string) => this.marcas.delete(c),
    contains: (c: string) => this.marcas.has(c) || this.className.split(' ').includes(c),
  }
  get children() {
    return this.filhos.filter((f): f is Elemento => f instanceof Elemento)
  }
  append(filho: unknown) {
    if (filho instanceof Elemento) filho.pai = this
    this.filhos.push(filho)
  }
  remove() {
    const irmaos = this.pai?.filhos
    if (irmaos !== undefined) irmaos.splice(irmaos.indexOf(this), 1)
    this.pai = null
  }
  cloneNode() {
    const semId: string[] = []
    const titulo = { removeAttribute: (a: string) => semId.push(`titulo:${a}`) }
    return {
      copiaDe: this,
      semId,
      removeAttribute: (a: string) => semId.push(`secao:${a}`),
      querySelectorAll: (seletor: string) => (seletor === '[id]' ? [titulo] : []),
    }
  }
}

function montar(comSecao = true) {
  const body = new Elemento()
  const secao = new Elemento()
  const ouvintes = new Map<string, () => void>()
  const doc = {
    body,
    getElementById: (id: string) => (comSecao && id === 'estoque-por-item' ? secao : null),
    createElement: () => new Elemento(),
  }
  const janela = {
    print: vi.fn(),
    addEventListener: (nome: string, f: () => void) => ouvintes.set(nome, f),
    removeEventListener: (nome: string) => ouvintes.delete(nome),
  }
  const imprimir = () => {
    imprimirSecao(doc as unknown as Document, janela as unknown as Window, 'estoque-por-item')
  }
  return { body, secao, janela, ouvintes, imprimir }
}

describe('imprimirSecao (S-28)', () => {
  test('a cópia da seção (sem ids) vai para o <body>, na .raiz; o <body> é marcado e a impressão abre', () => {
    const { body, secao, janela, imprimir } = montar()
    imprimir()
    expect(body.children).toHaveLength(1)
    const [copia] = body.children
    expect(copia?.className).toBe(`${px('raiz')} ${gx('copia')}`)
    expect(copia?.filhos).toMatchObject([{ copiaDe: secao, semId: ['secao:id', 'titulo:id'] }])
    expect(body.marcas.has(gx('imprimindo'))).toBe(true)
    expect(janela.print).toHaveBeenCalledOnce()
  })

  test('depois da impressão, a cópia e a marca saem', () => {
    const { body, ouvintes, imprimir } = montar()
    imprimir()
    ouvintes.get('afterprint')?.()
    expect(body.children).toHaveLength(0)
    expect(body.marcas.size).toBe(0)
    expect(ouvintes.has('afterprint')).toBe(false)
  })

  test('uma cópia que sobrou não sai duas vezes no papel', () => {
    const { body, imprimir } = montar()
    imprimir()
    imprimir()
    expect(body.children).toHaveLength(1)
  })

  test('sem a seção na página, nada acontece', () => {
    const { body, janela, imprimir } = montar(false)
    imprimir()
    expect(body.children).toHaveLength(0)
    expect(janela.print).not.toHaveBeenCalled()
  })
})
