import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { SaidaEstoqueListar, SaidaPecas } from '@baly/core/resgate/esquemas'

/**
 * S-15 (P-338): o fardo de Baly Limão, peça comum às faixas de 45, 75 e 200, numa linha própria no topo da tabela do
 * Estoque, renderizada como o servidor manda ao navegador, com as Server Actions e o roteador dublados (nada é chamado
 * ao renderizar). Quem barra é o serviço e o banco (pgTAP 047 e testes do núcleo).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/gestao', () => ({
  ajustarEstoque: vi.fn(),
  reporEstoque: vi.fn(),
  ajustarPeca: vi.fn(),
  reporPeca: vi.fn(),
  ajustarModelo: vi.fn(),
  criarModelo: vi.fn(),
  removerModelo: vi.fn(),
  reporModelo: vi.fn(),
}))

const { Estoque } = await import('./Estoque.tsx')

const FARDO: SaidaPecas[number] = {
  id: 1,
  nome: 'Fardo Baly Limão',
  estoque_total: 360,
  reservado: 164,
  entregue: 2,
  disponivel: 196,
  pct_restante: 54.4,
  estado: 'disponivel',
  faixas: [
    { premio_id: 3, nome: '1 FD Baly Limão + Energito', faixa_pontos: 45, ativo: true },
    { premio_id: 5, nome: '1 FD Baly + Cooler', faixa_pontos: 75, ativo: true },
    { premio_id: 8, nome: 'Kit Caixa Baly Verão', faixa_pontos: 200, ativo: true },
  ],
}

const KIT: SaidaEstoqueListar[number] = {
  premio_id: 3,
  nome: '1 FD Baly Limão + Energito',
  modelo: 'Energito',
  faixa_pontos: 45,
  descricao: null,
  imagem_url: null,
  estoque_total: 670,
  reservado: 78,
  entregue: 0,
  disponivel: 592,
  pct_restante: 88.4,
  estado: 'disponivel',
  ativo: true,
  valor_mercado: 5,
  teve_resgate: true,
  por_modelo: false,
}
const OUTRA: SaidaEstoqueListar[number] = { ...KIT, premio_id: 9, nome: 'Garrafa Baly', faixa_pontos: 30 }

const conta = (html: string, trecho: string) => html.split(trecho).length - 1

describe('Estoque: o fardo, peça comum às faixas (S-15)', () => {
  test('o fardo numa linha própria, no topo, com os números e as faixas que o levam', () => {
    const html = renderToStaticMarkup(<Estoque itens={[KIT, OUTRA]} pecas={[FARDO]} podeRepor podeAjustar />)
    expect(html).toContain('<b>Fardo Baly Limão</b>')
    expect(html).toContain('Estoque comum às faixas de 45, 75 e 200 pontos')
    for (const n of ['360', '164', '2', '196']) expect(html).toContain(`>${n}<`)
    expect(html).toContain('54.4%')
    expect(html.indexOf('<b>Fardo Baly Limão</b>')).toBeLessThan(html.indexOf('<b>1 FD Baly Limão + Energito</b>'))
  })

  test('a faixa que leva o fardo diz isso; a que não leva, não', () => {
    const html = renderToStaticMarkup(<Estoque itens={[KIT, OUTRA]} pecas={[FARDO]} podeRepor podeAjustar />)
    expect(html).toContain('Faixa de 45 · + 1 Fardo Baly Limão (estoque comum)')
    expect(conta(html, '+ 1 Fardo Baly Limão')).toBe(1)
    expect(html).toContain('>670<')
  })

  test('os botões seguem o papel também na linha do fardo', () => {
    const logistica = renderToStaticMarkup(<Estoque itens={[KIT]} pecas={[FARDO]} podeRepor podeAjustar={false} />)
    expect(conta(logistica, '>Repor<')).toBe(2)
    expect(logistica).not.toContain('Ajustar total')
    const auditor = renderToStaticMarkup(<Estoque itens={[KIT]} pecas={[FARDO]} podeRepor={false} podeAjustar />)
    expect(auditor).not.toContain('>Repor<')
    expect(conta(auditor, 'Ajustar total')).toBe(2)
  })

  test('faltando fardo para os brindes já concedidos: o aviso diz quantos', () => {
    const falta = { ...FARDO, estoque_total: 160, disponivel: -4, pct_restante: 0, estado: 'esgotado' as const }
    const html = renderToStaticMarkup(<Estoque itens={[KIT]} pecas={[falta]} podeRepor podeAjustar />)
    expect(html).toContain('Faltam 4 de Fardo Baly Limão para os brindes já concedidos.')
    expect(html).toContain('Esgotado')
    expect(renderToStaticMarkup(<Estoque itens={[KIT]} pecas={[FARDO]} podeRepor podeAjustar />)).not.toContain(
      'Faltam',
    )
  })

  test('sem a migração (nenhuma peça): a tabela fica como antes', () => {
    const html = renderToStaticMarkup(<Estoque itens={[KIT]} podeRepor podeAjustar />)
    expect(html).not.toContain('Estoque comum')
    expect(html).not.toContain('+ 1')
    expect(conta(html, '>Repor<')).toBe(1)
  })
})
