import { describe, expect, test } from 'vitest'
import {
  acumuladoNaCartela,
  brindesAguardandoEndereco,
  estadoDoSelo,
  FAIXAS_DO_REGULAMENTO,
  montarFaixas,
  pontosDasFaixas,
  progressoAteOTeto,
  proximaFaixa,
  seloDeFaixa,
  TETO_DE_PONTOS,
} from './faixas.ts'
import type { FaixaDoServidor } from './faixas.ts'

describe('faixas do regulamento (8.2) e teto de 200 (6.6)', () => {
  test('as 8 faixas e o teto', () => {
    expect(FAIXAS_DO_REGULAMENTO).toEqual([30, 45, 60, 75, 90, 120, 150, 200])
    expect(TETO_DE_PONTOS).toBe(200)
  })

  test('acumulado mostrado: nunca negativo nem acima do teto', () => {
    expect(acumuladoNaCartela(-5)).toBe(0)
    expect(acumuladoNaCartela(66)).toBe(66)
    expect(acumuladoNaCartela(214)).toBe(200)
    expect(acumuladoNaCartela(Number.NaN)).toBe(0)
  })

  test('com 66 pontos: 30, 45 e 60 atingidas; a próxima é 75, faltam 9', () => {
    const faixas = montarFaixas(66)
    expect(faixas.filter((f) => f.atingida).map((f) => f.pontos)).toEqual([30, 45, 60])
    expect(proximaFaixa(faixas)).toMatchObject({ pontos: 75, faltam: 9, nome: null })
  })

  test('faixas cumulativas: atingir várias de uma vez marca todas (8.2.2)', () => {
    expect(montarFaixas(120).filter((f) => f.atingida)).toHaveLength(6)
  })

  test('com 200 ou mais, todas atingidas e nenhuma próxima', () => {
    expect(montarFaixas(250).every((f) => f.atingida)).toBe(true)
    expect(proximaFaixa(montarFaixas(200))).toBeNull()
  })

  test('sem pontos, a próxima é 30 e faltam 30', () => {
    expect(proximaFaixa(montarFaixas(0))).toMatchObject({ pontos: 30, faltam: 30 })
  })

  test('fase 2: com a lista do servidor, vale o "atingida" dele, na ordem das faixas', () => {
    const doServidor: FaixaDoServidor[] = [
      { id: 2, nome: 'Brinde B', faixa_pontos: 45, atingida: false, brinde: null },
      {
        id: 1,
        nome: 'Brinde A',
        faixa_pontos: 30,
        atingida: true,
        brinde: {
          protocolo: 'BALY-2026-000001',
          status: 'aguardando_endereco',
          rotulo: 'Cadastre o endereço de entrega no seu perfil',
          prazo_postagem_ate: '2026-12-10T03:00:00.000Z',
        },
      },
    ]
    const faixas = montarFaixas(40, doServidor)
    expect(faixas.map((f) => [f.pontos, f.nome, f.atingida, f.faltam])).toEqual([
      [30, 'Brinde A', true, 0],
      [45, 'Brinde B', false, 5],
    ])
    expect(faixas[0]?.brinde?.protocolo).toBe('BALY-2026-000001')
    expect(brindesAguardandoEndereco(faixas)).toBe(1)
  })

  test('brindes_especificacao: descrição e foto da faixa passam; sem elas (ou sem servidor), nulas', () => {
    const foto = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/premios/1/x.jpg'
    const faixas = montarFaixas(0, [
      {
        id: 1,
        nome: 'Brinde A',
        faixa_pontos: 30,
        descricao: '01 ioiô',
        imagem_url: foto,
        atingida: false,
        brinde: null,
      },
      { id: 2, nome: 'Brinde B', faixa_pontos: 45, atingida: false, brinde: null },
    ])
    expect(faixas.map((f) => [f.descricao, f.imagem_url])).toEqual([
      ['01 ioiô', foto],
      [null, null],
    ])
    expect(montarFaixas(0).every((f) => f.descricao === null && f.imagem_url === null)).toBe(true)
  })

  test('as faixas marcadas na cartela: as do servidor, ou as do regulamento sem nenhuma ativa', () => {
    expect(pontosDasFaixas([{ faixa_pontos: 30 }, { faixa_pontos: 60 }])).toEqual([30, 60])
    expect(pontosDasFaixas([])).toEqual(FAIXAS_DO_REGULAMENTO)
    expect(pontosDasFaixas(null)).toEqual(FAIXAS_DO_REGULAMENTO)
  })

  test('lista do servidor vazia → as faixas do regulamento', () => {
    expect(montarFaixas(10, [])).toHaveLength(8)
  })

  test('progresso até o teto', () => {
    expect(progressoAteOTeto(50)).toBe(25)
    expect(progressoAteOTeto(300)).toBe(100)
  })
})

describe('selos da cartela', () => {
  test('validados, depois em análise, depois a conquistar', () => {
    expect(estadoDoSelo(66, 66, 12)).toBe('ok')
    expect(estadoDoSelo(67, 66, 12)).toBe('analise')
    expect(estadoDoSelo(78, 66, 12)).toBe('analise')
    expect(estadoDoSelo(79, 66, 12)).toBe('vazio')
  })

  test('o acumulado acima do teto não transborda', () => {
    expect(estadoDoSelo(200, 500, 0)).toBe('ok')
    expect(estadoDoSelo(150, 500, 0, 100)).toBe('vazio')
  })

  test('selos das faixas', () => {
    expect(seloDeFaixa(30)).toBe(true)
    expect(seloDeFaixa(31)).toBe(false)
    expect(seloDeFaixa(200)).toBe(true)
  })
})
