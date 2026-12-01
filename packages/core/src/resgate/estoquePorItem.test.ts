import { describe, expect, test } from 'vitest'
import type { SaidaEstoqueListar, SaidaModelos, SaidaPecas, SaidaRitmo } from './esquemas.ts'
import { duraDe, estoquePorItem, farolDe, nomePelaRegra, textoDasFaixas, textoDoDura } from './estoquePorItem.ts'

/**
 * S-28 (P-371): a seção "Estoque por item" junta o que as leituras do estoque já trazem (as faixas, as peças comuns e
 * os modelos de ioiô) num item físico por linha, com o farol pelo % livre e por quanto tempo o livre dá no ritmo das
 * concessões dos últimos 14 dias. Os números são os do print da Baly de 01/12 (o ioiô, de exemplo).
 */
type Faixa = SaidaEstoqueListar[number]

const faixa = (o: Partial<Faixa> & Pick<Faixa, 'premio_id' | 'nome' | 'faixa_pontos'>): Faixa => ({
  modelo: 'Unidade',
  descricao: null,
  imagem_url: null,
  estoque_total: 0,
  reservado: 0,
  entregue: 0,
  disponivel: (o.estoque_total ?? 0) - (o.reservado ?? 0),
  pct_restante: 0,
  estado: 'disponivel',
  ativo: true,
  valor_mercado: null,
  teve_resgate: true,
  por_modelo: false,
  nome_no_estoque: null,
  ...o,
})

const IOIO = (id: number, pontos: number, reservado: number, entregue = 0) =>
  faixa({ premio_id: id, nome: 'Ioiô Baly', faixa_pontos: pontos, reservado, entregue, por_modelo: true })

const FAIXAS: SaidaEstoqueListar = [
  IOIO(1, 30, 188, 10),
  faixa({
    premio_id: 2,
    nome: '1 FD Baly Limão + Energito',
    faixa_pontos: 45,
    estoque_total: 670,
    reservado: 140,
    entregue: 3,
    nome_no_estoque: 'Energito',
  }),
  IOIO(3, 60, 117, 5),
  faixa({
    premio_id: 4,
    nome: '1 FD Baly + Cooler',
    faixa_pontos: 75,
    estoque_total: 247,
    reservado: 98,
    nome_no_estoque: 'Minicooler',
  }),
  IOIO(5, 90, 84),
  IOIO(6, 120, 69),
  IOIO(7, 150, 63),
  faixa({
    premio_id: 8,
    nome: 'Kit Caixa Baly Verão',
    faixa_pontos: 200,
    estoque_total: 35,
    reservado: 49,
    nome_no_estoque: 'Kit Caixa Baly Verão',
  }),
]

const f = (premio_id: number, faixa_pontos: number, nome: string) => ({ premio_id, nome, faixa_pontos, ativo: true })

const PECAS: SaidaPecas = [
  {
    id: 1,
    nome: 'Fardo Baly Limão',
    estoque_total: 360,
    reservado: 287,
    entregue: 3,
    disponivel: 73,
    pct_restante: 20.3,
    estado: 'disponivel',
    faixas: [f(2, 45, '1 FD Baly Limão + Energito'), f(4, 75, '1 FD Baly + Cooler'), f(8, 200, 'Kit Caixa Baly Verão')],
  },
]

const MODELOS: SaidaModelos = {
  modelos: [{ id: 1, nome: 'Modelo A', estoque_total: 750, separado: 120, disponivel: 630, ativo: true }],
  estoque: { total: 750, separado: 120, em_maos: 630, pendentes: 401, restante: 229 },
  faixas: [
    f(1, 30, 'Ioiô Baly'),
    f(3, 60, 'Ioiô Baly'),
    f(5, 90, 'Ioiô Baly'),
    f(6, 120, 'Ioiô Baly'),
    f(7, 150, 'Ioiô Baly'),
  ],
}

/** Nos últimos 14 dias: 20 brindes de 45, 10 de 75, 6 de 200 e 40 de ioiô (25 de 30 e 15 de 60). */
const RITMO: SaidaRitmo = {
  dias: 14,
  desde: '2026-11-17T15:00:00.000Z',
  faixas: [
    { premio_id: 1, concedidos: 25 },
    { premio_id: 2, concedidos: 20 },
    { premio_id: 3, concedidos: 15 },
    { premio_id: 4, concedidos: 10 },
    { premio_id: 8, concedidos: 6 },
  ],
}

const juntar = (o: Partial<Parameters<typeof estoquePorItem>[0]> = {}) =>
  estoquePorItem({ faixas: FAIXAS, pecas: PECAS, modelos: MODELOS, ritmo: RITMO, ...o })
const item = (r: ReturnType<typeof estoquePorItem>, nome: string) => {
  const achado = r.itens.find((i) => i.nome === nome)
  if (achado === undefined) throw new Error(`item não encontrado: ${nome}`)
  return achado
}

describe('estoquePorItem: um item físico por linha (S-28)', () => {
  test('a ordem: as peças, as faixas com estoque próprio (pela faixa) e o ioiô por último', () => {
    expect(juntar().itens.map((i) => i.nome)).toEqual([
      'Fardo Baly Limão',
      'Energito',
      'Minicooler',
      'Kit Caixa Baly Verão',
      'Ioiô Baly (todos os modelos)',
    ])
  })

  test('o fardo: os números da peça, as três faixas que o levam e o ritmo somado delas', () => {
    expect(item(juntar(), 'Fardo Baly Limão')).toMatchObject({
      tipo: 'peca',
      faixas: [45, 75, 200],
      comprado: 360,
      prometido: 287,
      entregue: 3,
      livre: 73,
      pct_livre: 20.2,
      farol: 'amarelo',
      concedidos_no_periodo: 36,
      // 73 livres ÷ (36 em 14 dias) ≈ 28 dias: 4 semanas.
      dura: { tipo: 'semanas', semanas: 4 },
    })
  })

  test('a faixa com estoque próprio: os números da faixa (a outra peça) e o ritmo dela', () => {
    expect(item(juntar(), 'Energito')).toMatchObject({
      tipo: 'faixa',
      faixas: [45],
      comprado: 670,
      prometido: 140,
      entregue: 3,
      livre: 530,
      pct_livre: 79.1,
      farol: 'verde',
      concedidos_no_periodo: 20,
      dura: { tipo: 'semanas', semanas: 53 },
    })
  })

  test('o kit em falta: livre negativo, vermelho e "já falta"', () => {
    expect(item(juntar(), 'Kit Caixa Baly Verão')).toMatchObject({
      comprado: 35,
      prometido: 49,
      livre: -14,
      pct_livre: -40,
      farol: 'vermelho',
      dura: { tipo: 'ja_falta' },
    })
  })

  test('o ioiô: comprado = total dos modelos; prometido = separados + à espera; entregue e ritmo das cinco faixas', () => {
    expect(item(juntar(), 'Ioiô Baly (todos os modelos)')).toMatchObject({
      tipo: 'ioio',
      faixas: [30, 60, 90, 120, 150],
      comprado: 750,
      prometido: 521,
      entregue: 15,
      livre: 229,
      pct_livre: 30.5,
      farol: 'verde',
      concedidos_no_periodo: 40,
      dura: { tipo: 'semanas', semanas: 11 },
    })
  })

  test('sem a leitura dos modelos, o ioiô fica fora (a tela mostra o erro da seção dos modelos)', () => {
    expect(juntar({ modelos: null }).itens.map((i) => i.nome)).not.toContain('Ioiô Baly (todos os modelos)')
  })

  test('sem faixa por modelo e sem modelo, nenhum ioiô', () => {
    const semIoio = juntar({
      faixas: FAIXAS.filter((x) => !x.por_modelo),
      modelos: { modelos: [], estoque: { total: 0, separado: 0, em_maos: 0, pendentes: 0, restante: 0 }, faixas: [] },
    })
    expect(semIoio.itens.map((i) => i.tipo)).not.toContain('ioio')
  })

  test('sem peças (banco antes da fardo_comum): só as faixas e o ioiô', () => {
    expect(juntar({ pecas: [] }).itens.map((i) => i.tipo)).toEqual(['faixa', 'faixa', 'faixa', 'ioio'])
  })

  test('faixa inativa: fora se vazia; com números, entra marcada', () => {
    const vazia = faixa({ premio_id: 20, nome: 'Garrafa', faixa_pontos: 250, ativo: false })
    const comNumeros = faixa({ premio_id: 21, nome: 'Boné', faixa_pontos: 260, ativo: false, estoque_total: 10 })
    const r = juntar({ faixas: [...FAIXAS, vazia, comNumeros] })
    expect(r.itens.map((i) => i.nome)).not.toContain('Garrafa')
    expect(item(r, 'Boné')).toMatchObject({ inativa: true, comprado: 10 })
    expect(item(r, 'Energito').inativa).toBe(false)
  })

  test('o nome: pelo campo; sem ele, pela regra do nome da faixa', () => {
    const semCampo = juntar({ faixas: FAIXAS.map((x) => ({ ...x, nome_no_estoque: null })) })
    expect(semCampo.itens.map((i) => i.nome)).toEqual([
      'Fardo Baly Limão',
      'Energito',
      'Cooler',
      'Kit Caixa Baly Verão',
      'Ioiô Baly (todos os modelos)',
    ])
  })

  test('sem o ritmo (banco antes do `aplicar`): o "Dura" fica vazio, menos onde já falta', () => {
    const r = juntar({ ritmo: null })
    expect(r.ritmo).toBeNull()
    expect(item(r, 'Energito')).toMatchObject({ concedidos_no_periodo: null, dura: { tipo: 'sem_ritmo' } })
    expect(item(r, 'Kit Caixa Baly Verão').dura).toEqual({ tipo: 'ja_falta' })
  })

  test('os quadros: os itens de cada cor, na ordem da lista', () => {
    expect(juntar().quadros).toEqual({
      vermelho: ['faixa:8'],
      amarelo: ['peca:1'],
      verde: ['faixa:2', 'faixa:4', 'ioio'],
    })
  })

  test('o ritmo devolvido junto (a tela e a CLI dizem a janela)', () => {
    expect(juntar().ritmo).toEqual({ dias: 14, desde: '2026-11-17T15:00:00.000Z' })
  })
})

describe('farolDe: pelo % livre (verde 30% ou mais; amarelo de 10% a menos de 30%; vermelho abaixo)', () => {
  test.each([
    [1000, 300, 'verde'],
    [1000, 299, 'amarelo'],
    [1000, 100, 'amarelo'],
    [1000, 99, 'vermelho'],
    [1000, 0, 'vermelho'],
    [1000, -5, 'vermelho'],
    [0, 0, 'vermelho'],
    [3, 1, 'verde'],
  ] as const)('comprado %i, livre %i → %s', (comprado, livre, cor) => {
    expect(farolDe(comprado, livre)).toBe(cor)
  })
})

describe('duraDe: por quanto tempo o livre dá no ritmo do período', () => {
  test.each([
    [73, 36, 14, { tipo: 'semanas', semanas: 4 }],
    [14, 2, 14, { tipo: 'semanas', semanas: 14 }],
    [6, 14, 14, { tipo: 'menos_de_1_semana' }],
    [7, 14, 14, { tipo: 'semanas', semanas: 1 }],
    [10, 0, 14, { tipo: 'sem_saida', dias: 14 }],
    [0, 5, 14, { tipo: 'ja_falta' }],
    [-3, 5, 14, { tipo: 'ja_falta' }],
    [10, null, 14, { tipo: 'sem_ritmo' }],
  ] as const)('livre %i, %s concedidos em %i dias → %o', (livre, concedidos, dias, esperado) => {
    expect(duraDe(livre, concedidos, dias)).toEqual(esperado)
  })

  test('o texto', () => {
    expect(textoDoDura({ tipo: 'semanas', semanas: 1 })).toBe('≈ 1 semana')
    expect(textoDoDura({ tipo: 'semanas', semanas: 4 })).toBe('≈ 4 semanas')
    expect(textoDoDura({ tipo: 'menos_de_1_semana' })).toBe('menos de 1 semana')
    expect(textoDoDura({ tipo: 'sem_saida', dias: 14 })).toBe('sem saída em 14 dias')
    expect(textoDoDura({ tipo: 'ja_falta' })).toBe('já falta')
    expect(textoDoDura({ tipo: 'sem_ritmo' })).toBe('—')
  })
})

describe('nomes e faixas em texto', () => {
  test.each([
    ['1 FD Baly Limão + Energito', 'Energito'],
    ['01 FD BALY + 01 Cooler', 'Cooler'],
    ['Kit Caixa Baly Verão', 'Kit Caixa Baly Verão'],
    ['10 Copos', '10 Copos'],
    ['Copo + ', 'Copo +'],
    ['A + B + 2 Bonés', 'Bonés'],
  ])('%s → %s', (nome, esperado) => {
    expect(nomePelaRegra(nome)).toBe(esperado)
  })

  test('as faixas, sem repetir e em ordem', () => {
    expect(textoDasFaixas([])).toBe('')
    expect(textoDasFaixas([45])).toBe('faixa de 45 pontos')
    expect(textoDasFaixas([200, 45, 75, 45])).toBe('faixas de 45, 75 e 200 pontos')
  })
})
