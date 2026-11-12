import { describe, expect, test } from 'vitest'
import { IDADES_DA_FILA } from '@baly/core/painel/esquemas'
import {
  barraDoBrinde,
  descreverBarras,
  descreverSeries,
  diaMesDoDia,
  escala,
  fatias,
  indicesDosRotulos,
  maioresPrimeiro,
  numeroCurto,
  pontosDaLinha,
  porcentagem,
  posicao,
  posicaoX,
  ROTULOS_DA_IDADE,
  rotuloDaFaixaDePontos,
  rotulosDoEixo,
  temDados,
  textoDaArea,
  textoDeHoras,
  textoDosPontos,
  textoPorcento,
} from './graficos.ts'

describe('escala do eixo (máximo "redondo" e marcas)', () => {
  test('exemplos: passo de 1, 2, 2,5 ou 5 vezes 10ⁿ, sempre inteiro', () => {
    expect(escala(7)).toEqual({ maximo: 8, passo: 2, marcas: [0, 2, 4, 6, 8] })
    expect(escala(100)).toEqual({ maximo: 100, passo: 25, marcas: [0, 25, 50, 75, 100] })
    expect(escala(101)).toEqual({ maximo: 150, passo: 50, marcas: [0, 50, 100, 150] })
    expect(escala(1234)).toEqual({ maximo: 1500, passo: 500, marcas: [0, 500, 1000, 1500] })
    expect(escala(1000)).toEqual({ maximo: 1000, passo: 250, marcas: [0, 250, 500, 750, 1000] })
    expect(escala(10)).toEqual({ maximo: 10, passo: 5, marcas: [0, 5, 10] })
    expect(escala(3)).toEqual({ maximo: 3, passo: 1, marcas: [0, 1, 2, 3] })
    expect(escala(1)).toEqual({ maximo: 1, passo: 1, marcas: [0, 1] })
    expect(escala(1_000_000).passo).toBe(250_000)
  })

  test('sem valor positivo (zero, negativo, NaN, infinito): eixo de 0 a 1', () => {
    for (const maior of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(escala(maior)).toEqual({ maximo: 1, passo: 1, marcas: [0, 1] })
    }
  })

  test('para qualquer contagem: o topo cobre o maior valor, o passo é inteiro e há de 2 a 6 marcas', () => {
    for (let maior = 1; maior <= 20_000; maior += maior < 200 ? 1 : 37) {
      const e = escala(maior)
      expect(e.maximo).toBeGreaterThanOrEqual(maior)
      expect(e.maximo - e.passo).toBeLessThan(maior)
      expect(Number.isInteger(e.passo)).toBe(true)
      expect(e.marcas[0]).toBe(0)
      expect(e.marcas.at(-1)).toBe(e.maximo)
      expect(e.marcas.length).toBeGreaterThanOrEqual(2)
      expect(e.marcas.length).toBeLessThanOrEqual(6)
    }
  })
})

describe('posições no espaço 0–100 do SVG', () => {
  test('posição do valor no eixo, presa nas pontas; eixo sem tamanho, 0', () => {
    expect(posicao(50, 100)).toBe(50)
    expect(posicao(1, 3)).toBe(33.33)
    expect(posicao(150, 100)).toBe(100)
    expect(posicao(-1, 100)).toBe(0)
    expect(posicao(5, 0)).toBe(0)
    expect(posicao(Number.NaN, 10)).toBe(0)
  })

  test('x: o primeiro na esquerda, o último na direita, um ponto só no meio', () => {
    expect(posicaoX(0, 31)).toBe(0)
    expect(posicaoX(15, 31)).toBe(50)
    expect(posicaoX(30, 31)).toBe(100)
    expect(posicaoX(0, 1)).toBe(50)
  })

  test('pontos da linha (o 0 embaixo), o points do polyline e a área sob a linha', () => {
    const pontos = pontosDaLinha([0, 5, 10], 10)
    expect(pontos).toEqual([
      { x: 0, y: 100 },
      { x: 50, y: 50 },
      { x: 100, y: 0 },
    ])
    expect(textoDosPontos(pontos)).toBe('0,100 50,50 100,0')
    expect(textoDaArea(pontos)).toBe('0,100 50,50 100,0 100,100 0,100')
  })

  test('linha vazia: sem pontos e sem área', () => {
    expect(pontosDaLinha([], 10)).toEqual([])
    expect(textoDosPontos([])).toBe('')
    expect(textoDaArea([])).toBe('')
  })

  test('rótulos do eixo x: no máximo 5, espalhados, com o primeiro e o último', () => {
    expect(indicesDosRotulos(31)).toEqual([0, 8, 15, 23, 30])
    expect(indicesDosRotulos(24)).toEqual([0, 6, 12, 17, 23])
    expect(indicesDosRotulos(3)).toEqual([0, 1, 2])
    expect(indicesDosRotulos(0)).toEqual([])
    expect(indicesDosRotulos(10, 1)).toEqual([9])
  })
})

describe('porcentagens', () => {
  test('parte sobre o todo, 1 casa, entre 0 e 100; sem base, null', () => {
    expect(porcentagem(1, 3)).toBe(33.3)
    expect(porcentagem(2, 3)).toBe(66.7)
    expect(porcentagem(5, 4)).toBe(100)
    expect(porcentagem(-1, 10)).toBe(0)
    expect(porcentagem(0, 0)).toBeNull()
    expect(porcentagem(3, Number.NaN)).toBeNull()
  })

  test('texto em pt-BR, com vírgula; sem base, travessão', () => {
    expect(textoPorcento(42.5)).toBe('42,5%')
    expect(textoPorcento(100)).toBe('100%')
    expect(textoPorcento(0)).toBe('0%')
    expect(textoPorcento(null)).toBe('—')
  })

  test('fatias de uma barra dividida: sobre a base, ou sobre a soma quando ela passa da base', () => {
    expect(fatias([3, 1], 8)).toEqual([
      { inicio: 0, largura: 37.5 },
      { inicio: 37.5, largura: 12.5 },
    ])
    expect(fatias([5, 5], 4)).toEqual([
      { inicio: 0, largura: 50 },
      { inicio: 50, largura: 50 },
    ])
    expect(fatias([1, -3, 1])).toEqual([
      { inicio: 0, largura: 50 },
      { inicio: 50, largura: 0 },
      { inicio: 50, largura: 50 },
    ])
    expect(fatias([0, 0])).toEqual([
      { inicio: 0, largura: 0 },
      { inicio: 0, largura: 0 },
    ])
    expect(fatias([])).toEqual([])
  })
})

describe('barra do brinde por faixa (estados sobre o estoque)', () => {
  const brinde = { disponivel: 2, em_conferencia: 1, com_logistica: 1, enviados: 0, entregues: 6, estoque_total: 20 }

  test('dentro do estoque: cada estado sobre o total, o resto livre, sem marca de limite', () => {
    const barra = barraDoBrinde(brinde)
    expect(barra.fatias.disponivel).toEqual({ inicio: 0, largura: 10 })
    expect(barra.fatias.em_conferencia).toEqual({ inicio: 10, largura: 5 })
    expect(barra.fatias.com_logistica).toEqual({ inicio: 15, largura: 5 })
    expect(barra.fatias.enviados).toEqual({ inicio: 20, largura: 0 })
    expect(barra.fatias.entregues).toEqual({ inicio: 20, largura: 30 })
    expect(barra.livre).toBe(50)
    expect(barra.limite).toBeNull()
  })

  test('concedido acima do estoque: a barra vai até o concedido, nada livre, e marca onde o estoque acabou', () => {
    const barra = barraDoBrinde({ ...brinde, estoque_total: 8 })
    expect(barra.fatias.entregues).toEqual({ inicio: 40, largura: 60 })
    expect(barra.livre).toBe(0)
    expect(barra.limite).toBe(80)
  })

  test('sem estoque e sem concessão: barra vazia, nada livre', () => {
    const vazio = { disponivel: 0, em_conferencia: 0, com_logistica: 0, enviados: 0, entregues: 0, estoque_total: 0 }
    const barra = barraDoBrinde(vazio)
    expect(barra.livre).toBe(0)
    expect(barra.limite).toBeNull()
    expect(Object.values(barra.fatias).every((f) => f.largura === 0)).toBe(true)
  })
})

describe('textos em pt-BR', () => {
  test('número curto só a partir de 10 mil; o eixo num estilo só', () => {
    // O Intl separa o número da unidade com espaço inseparável (o "mil" não quebra de linha sozinho).
    const ns = ' '
    expect(numeroCurto(9999)).toBe('9.999')
    expect(numeroCurto(15_000)).toBe(`15${ns}mil`)
    expect(numeroCurto(1_500_000)).toBe(`1,5${ns}mi`)
    expect(rotulosDoEixo([0, 500, 1000, 1500])).toEqual(['0', '500', '1.000', '1.500'])
    expect(rotulosDoEixo([0, 5000, 10_000])).toEqual(['0', `5${ns}mil`, `10${ns}mil`])
  })

  test('horas até a decisão: em horas até 2 dias, depois em dias', () => {
    expect(textoDeHoras(5.3)).toBe('5,3 h')
    expect(textoDeHoras(47.9)).toBe('47,9 h')
    expect(textoDeHoras(60)).toBe('2,5 dias')
    expect(textoDeHoras(72)).toBe('3 dias')
    expect(textoDeHoras(0)).toBe('0 h')
    expect(textoDeHoras(null)).toBe('—')
  })

  test('dia sem fuso como "dd/mm"; o que não é dia volta igual', () => {
    expect(diaMesDoDia('2026-11-05')).toBe('05/11')
    expect(diaMesDoDia('ontem')).toBe('ontem')
  })

  test('faixa de pontos e faixas de idade da fila (todas as do contrato têm rótulo)', () => {
    expect(rotuloDaFaixaDePontos(0, 49)).toBe('0 a 49 pontos')
    expect(rotuloDaFaixaDePontos(1000, null)).toBe('1.000 pontos ou mais')
    for (const faixa of IDADES_DA_FILA) expect(ROTULOS_DA_IDADE[faixa]).not.toBe('')
    expect(ROTULOS_DA_IDADE.mais_de_10).toContain('fora do prazo')
  })
})

describe('listas', () => {
  test('maiores primeiro, sem mexer na original e mantendo a ordem dos empates', () => {
    const ufs = [
      { uf: 'RJ', total: 5 },
      { uf: 'SP', total: 9 },
      { uf: 'MG', total: 5 },
    ]
    expect(maioresPrimeiro(ufs, (u) => u.total).map((u) => u.uf)).toEqual(['SP', 'RJ', 'MG'])
    expect(ufs.map((u) => u.uf)).toEqual(['RJ', 'SP', 'MG'])
    expect(maioresPrimeiro([], () => 0)).toEqual([])
  })

  test('há dados: lista vazia ou só zeros, não', () => {
    expect(temDados([])).toBe(false)
    expect(temDados([0, 0, 0])).toBe(false)
    expect(temDados([0, 1])).toBe(true)
  })
})

describe('resumos para o leitor de tela', () => {
  test('séries: período, total e pico de cada uma', () => {
    const dias = ['2026-11-10', '2026-11-11', '2026-11-12']
    expect(
      descreverSeries(dias, [
        { nome: 'Enviados', valores: [3, 120, 7] },
        { nome: 'Recusados', valores: [0, 0, 0] },
      ]),
    ).toBe('De 10/11 a 12/11. Enviados: 130 no período, pico de 120 em 11/11. Recusados: 0 no período.')
  })

  test('sem dias e sem barras: "Sem dados ainda."', () => {
    expect(descreverSeries([], [{ nome: 'Enviados', valores: [] }])).toBe('Sem dados ainda.')
    expect(descreverBarras([])).toBe('Sem dados ainda.')
  })

  test('barras: rótulo e valor, na ordem', () => {
    expect(
      descreverBarras([
        { rotulo: 'SP', texto: '1.234' },
        { rotulo: 'RJ', texto: '567' },
      ]),
    ).toBe('SP: 1.234; RJ: 567.')
  })
})
