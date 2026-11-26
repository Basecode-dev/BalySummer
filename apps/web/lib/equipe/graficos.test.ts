import { describe, expect, test } from 'vitest'
import { IDADES_DA_FILA } from '@baly/core/painel/esquemas'
import {
  nivelDoDiaDePrazo,
  rotuloDoDiaDePrazo,
  textoDeDiasUteis,
  barraDoBrinde,
  descreverBarras,
  descreverSeries,
  diaMesDoDia,
  escala,
  estadoDaMadrugada,
  fatias,
  MINUTOS_DE_FOLGA_DA_MADRUGADA,
  indicesDosRotulos,
  maioresPrimeiro,
  numeroCurto,
  numeroDoCartao,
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

  test('número do cartão de KPI: inteiro com separador até 999.999; curto a partir de 1 milhão, com o completo', () => {
    const ns = ' '
    expect(numeroDoCartao(0)).toEqual({ texto: '0', completo: '0' })
    expect(numeroDoCartao(45_000)).toEqual({ texto: '45.000', completo: '45.000' })
    expect(numeroDoCartao(999_999)).toEqual({ texto: '999.999', completo: '999.999' })
    expect(numeroDoCartao(1_000_000)).toEqual({ texto: `1${ns}mi`, completo: '1.000.000' })
    expect(numeroDoCartao(18_765_432)).toEqual({ texto: `18,8${ns}mi`, completo: '18.765.432' })
    expect(numeroDoCartao(2_345_678_901)).toEqual({ texto: `2,3${ns}bi`, completo: '2.345.678.901' })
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
    // Sem faixa ativa (ou só a de 1 ponto), a madrugada manda [0, 0] e [1, sem teto].
    expect(rotuloDaFaixaDePontos(1, null)).toBe('1 ponto ou mais')
    expect(rotuloDaFaixaDePontos(200, null)).toBe('200 pontos ou mais')
    for (const faixa of IDADES_DA_FILA) expect(ROTULOS_DA_IDADE[faixa]).not.toBe('')
    expect(ROTULOS_DA_IDADE.mais_de_10).toContain('fora do prazo')
  })

  // S-18 (26/11): dias únicos no lugar das faixas.
  test('fila por dia útil: "0 dias úteis", "1 dia útil", "12 dias úteis"', () => {
    expect(textoDeDiasUteis(0)).toBe('0 dias úteis')
    expect(textoDeDiasUteis(1)).toBe('1 dia útil')
    expect(textoDeDiasUteis(12)).toBe('12 dias úteis')
    expect(textoDeDiasUteis(1500)).toBe('1.500 dias úteis')
  })

  test('prazo por dia: o rótulo e o nível, com os limites da tela de Entregas (3 e 7 dias)', () => {
    expect(rotuloDoDiaDePrazo(-2)).toBe('Atrasados há 2 dias')
    expect(rotuloDoDiaDePrazo(-1)).toBe('Atrasados há 1 dia')
    expect(rotuloDoDiaDePrazo(0)).toBe('Vencem agora')
    expect(rotuloDoDiaDePrazo(1)).toBe('Vencem em 1 dia')
    expect(rotuloDoDiaDePrazo(30)).toBe('Vencem em 30 dias')
    expect([-3, -1, 0, 1, 3, 4, 7, 8, 30].map(nivelDoDiaDePrazo)).toEqual([
      'atrasado',
      'atrasado',
      'critico',
      'critico',
      'critico',
      'alerta',
      'alerta',
      'ok',
      'ok',
    ])
  })

  test('faixa de pontos de um valor só: "Sem pontos" no 0 (nunca "0 a 0 pontos"), senão "N pontos"', () => {
    expect(rotuloDaFaixaDePontos(0, 0)).toBe('Sem pontos')
    expect(rotuloDaFaixaDePontos(50, 50)).toBe('50 pontos')
    expect(rotuloDaFaixaDePontos(1000, 1000)).toBe('1.000 pontos')
    expect(rotuloDaFaixaDePontos(1, 1)).toBe('1 ponto')
    expect(rotuloDaFaixaDePontos(1, 49)).toBe('1 a 49 pontos')
  })
})

describe('cálculo da madrugada em dia ou atrasado (pelo dia de São Paulo, contra o instantâneo)', () => {
  // 12:30 de 12/11 em São Paulo.
  const instantaneo = '2026-11-12T15:30:00.000Z'

  test('sem o 1º cálculo: calculando', () => {
    expect(estadoDaMadrugada(null, instantaneo)).toBe('calculando')
  })

  test('o último cálculo tem de ser de hoje (em São Paulo), não importa a idade', () => {
    // O das 00:01 de hoje (03:01 UTC): em dia.
    expect(estadoDaMadrugada('2026-11-12T03:01:00.000Z', instantaneo)).toBe('em_dia')
    // O primeiro, feito pela migração às 13:00 de ontem (só 23 h 30 min antes): cobre até anteontem, atrasado.
    expect(estadoDaMadrugada('2026-11-11T16:00:00.000Z', instantaneo)).toBe('atrasado')
    // 23:59 de ontem em São Paulo (02:59 UTC de hoje): ainda é de ontem, atrasado.
    expect(estadoDaMadrugada('2026-11-12T02:59:00.000Z', instantaneo)).toBe('atrasado')
    expect(estadoDaMadrugada('2026-11-10T06:05:00.000Z', instantaneo)).toBe('atrasado')
  })

  test('15 min de folga depois da meia-noite para o das 00:01 terminar', () => {
    expect(MINUTOS_DE_FOLGA_DA_MADRUGADA).toBe(15)
    const ontem = '2026-11-12T03:01:00.000Z'
    // 23:59 de 12/11: o de 12/11 ainda é o de hoje.
    expect(estadoDaMadrugada(ontem, '2026-11-13T02:59:00.000Z')).toBe('em_dia')
    // 00:10 e 00:14:59 de 13/11: dentro da folga.
    expect(estadoDaMadrugada(ontem, '2026-11-13T03:10:00.000Z')).toBe('em_dia')
    expect(estadoDaMadrugada(ontem, '2026-11-13T03:14:59.999Z')).toBe('em_dia')
    // A partir de 00:15 (e às 01:30) de 13/11 sem o cálculo de 13/11: o dia 12/11 falta nos totais e na série.
    expect(estadoDaMadrugada(ontem, '2026-11-13T03:15:00.000Z')).toBe('atrasado')
    expect(estadoDaMadrugada(ontem, '2026-11-13T04:30:00.000Z')).toBe('atrasado')
    expect(estadoDaMadrugada('2026-11-13T03:01:30.000Z', '2026-11-13T04:30:00.000Z')).toBe('em_dia')
  })

  test('o fuso do texto não muda a conta; data que não se lê conta como atrasada', () => {
    expect(estadoDaMadrugada('2026-11-12T00:01:00-03:00', instantaneo)).toBe('em_dia')
    expect(estadoDaMadrugada('2026-11-11T23:59:00-03:00', instantaneo)).toBe('atrasado')
    expect(estadoDaMadrugada('ontem', instantaneo)).toBe('atrasado')
    expect(estadoDaMadrugada('2026-11-12T06:05:00.000Z', 'agora')).toBe('atrasado')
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
