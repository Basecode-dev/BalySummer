import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { SaidaEstoqueListar, SaidaModelos } from '@baly/core/resgate/esquemas'

/**
 * S-13 (P-323): o estoque dos ioiôs por modelo, renderizado como o servidor manda ao navegador, com as Server Actions
 * e o roteador dublados (nada é chamado ao renderizar). Na tabela do Estoque, a faixa por modelo não mostra estoque
 * próprio nem os botões dele; a seção "Ioiôs por modelo" mostra o estoque comum, os modelos e as ações de cada papel;
 * no detalhe da logística, a separação de um ioiô pede o modelo (só os com saldo). Quem barra é o serviço e o banco
 * (pgTAP 044 e testes do núcleo).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/gestao', () => ({
  ajustarEstoque: vi.fn(),
  reporEstoque: vi.fn(),
  ajustarModelo: vi.fn(),
  criarModelo: vi.fn(),
  removerModelo: vi.fn(),
  reporModelo: vi.fn(),
}))
vi.mock('@/lib/acoes/logistica', () => ({
  avancar: vi.fn(),
  cancelar: vi.fn(),
  naoEntregue: vi.fn(),
  reenviar: vi.fn(),
}))

const { ModelosDeIoio, faixasEmTexto } = await import('./ModelosDeIoio.tsx')
const { Estoque } = await import('./Estoque.tsx')
const { AcoesDoResgate } = await import('./AcoesDoResgate.tsx')

const DADOS: SaidaModelos = {
  modelos: [
    { id: 1, nome: 'Tradicional', estoque_total: 40, separado: 10, disponivel: 30, ativo: true },
    { id: 2, nome: 'Melancia', estoque_total: 0, separado: 0, disponivel: 0, ativo: true },
    { id: 3, nome: 'Uva', estoque_total: 5, separado: 4, disponivel: 1, ativo: false },
  ],
  estoque: { total: 45, separado: 14, em_maos: 31, pendentes: 35, restante: -4 },
  faixas: [30, 60, 90].map((faixa_pontos, i) => ({
    premio_id: i + 1,
    nome: '01 ioiô BALY',
    faixa_pontos,
    ativo: true,
  })),
}

const ITEM = {
  premio_id: 1,
  nome: '01 ioiô BALY',
  modelo: 'Ioiô',
  faixa_pontos: 30,
  descricao: null,
  imagem_url: null,
  estoque_total: 99,
  reservado: 12,
  entregue: 3,
  disponivel: 87,
  pct_restante: 88,
  estado: 'disponivel',
  ativo: true,
  valor_mercado: 5,
  teve_resgate: true,
  por_modelo: true,
  nome_no_estoque: null,
} satisfies SaidaEstoqueListar[number]

describe('Estoque: a faixa por modelo (S-13)', () => {
  test('sem números próprios nem Repor e Ajustar; diz que o estoque é por modelo, com os concedidos e entregues', () => {
    const html = renderToStaticMarkup(<Estoque itens={[ITEM]} podeRepor podeAjustar />)
    expect(html).toContain('Estoque por modelo de ioiô (abaixo): 12 concedidos · 3 entregues')
    expect(html).not.toContain('>99<')
    expect(html).not.toContain('>Repor<')
    expect(html).not.toContain('Ajustar total')
  })

  test('a faixa comum continua com os números e os botões', () => {
    const html = renderToStaticMarkup(<Estoque itens={[{ ...ITEM, por_modelo: false }]} podeRepor podeAjustar />)
    expect(html).toContain('>99<')
    expect(html).toContain('>Repor<')
    expect(html).toContain('Ajustar total')
  })
})

describe('Ioiôs por modelo (S-13)', () => {
  test('o estoque comum, as faixas e o aviso quando faltam ioiôs para os já concedidos', () => {
    const html = renderToStaticMarkup(<ModelosDeIoio dados={DADOS} podeRepor podeAjustar />)
    expect(html).toContain('Estoque comum às faixas de 30, 60 e 90 pontos.')
    expect(html).toContain('Concedidos à espera da separação')
    expect(html).toContain('Faltam 4 ioiôs para os brindes já concedidos.')
    expect(html).toContain('Tradicional')
    expect(html).toContain('removido (unidade devolvida)')
  })

  test('os botões seguem o papel: logística repõe; auditor ajusta; todos criam e removem', () => {
    const logistica = renderToStaticMarkup(<ModelosDeIoio dados={DADOS} podeRepor podeAjustar={false} />)
    expect(logistica).toContain('>Repor<')
    expect(logistica).not.toContain('Ajustar total')
    const auditor = renderToStaticMarkup(<ModelosDeIoio dados={DADOS} podeRepor={false} podeAjustar />)
    expect(auditor).not.toContain('>Repor<')
    expect(auditor).toContain('Ajustar total')
    for (const html of [logistica, auditor]) {
      expect(html).toContain('Adicionar modelo')
      // Remover só nos ativos (o desativado com unidade devolvida não tem o botão).
      expect(html.match(/>Remover</g)).toHaveLength(2)
    }
  })

  test('sem faixa por modelo e sem falta: sem o aviso', () => {
    const html = renderToStaticMarkup(
      <ModelosDeIoio
        dados={{ ...DADOS, faixas: [], estoque: { ...DADOS.estoque, restante: 3 } }}
        podeRepor
        podeAjustar
      />,
    )
    expect(html).toContain('Nenhuma faixa usa o estoque por modelo.')
    expect(html).not.toContain('Faltam')
  })

  test('faixasEmTexto: uma, duas e várias faixas', () => {
    const f = (pontos: number[]) =>
      pontos.map((faixa_pontos) => ({ premio_id: 1, nome: 'x', faixa_pontos, ativo: true }))
    expect(faixasEmTexto(f([30]))).toBe('30 pontos')
    expect(faixasEmTexto(f([30, 60]))).toBe('30 e 60 pontos')
    expect(faixasEmTexto(f([30, 60, 90, 120, 150]))).toBe('30, 60, 90, 120 e 150 pontos')
    expect(faixasEmTexto(f([60, 30, 30, 60, 90]))).toBe('30, 60 e 90 pontos')
    expect(faixasEmTexto([])).toBe('')
  })
})

describe('logística: a separação de um ioiô pede o modelo (S-13)', () => {
  test('aprovado, faixa por modelo: escolha do modelo (só os com saldo) e "Marcar como separada" no formulário', () => {
    const html = renderToStaticMarkup(
      <AcoesDoResgate
        id={7}
        protocolo="BALY-2026-000007"
        status="aprovado"
        origem="faixa"
        temRastreio={false}
        porModelo
        modelos={[{ id: 1, nome: 'Tradicional', disponivel: 30 }]}
      />,
    )
    expect(html).toContain('name="modelo_id"')
    expect(html).toContain('required')
    expect(html).toContain('Tradicional · 30 em estoque')
    expect(html).toContain('Marcar como separada')
  })

  test('sem modelo com saldo: sem o botão, com o caminho para o Estoque', () => {
    const html = renderToStaticMarkup(
      <AcoesDoResgate
        id={7}
        protocolo="BALY-2026-000007"
        status="aprovado"
        origem="faixa"
        temRastreio={false}
        porModelo
        modelos={[]}
      />,
    )
    expect(html).toContain('Nenhum modelo de ioiô com unidade em estoque.')
    expect(html).toContain('href="/admin/estoque"')
    expect(html).not.toContain('Marcar como separada')
  })

  test('faixa comum: o botão de sempre, sem escolha de modelo', () => {
    const html = renderToStaticMarkup(
      <AcoesDoResgate id={7} protocolo="BALY-2026-000007" status="aprovado" origem="faixa" temRastreio={false} />,
    )
    expect(html).toContain('Marcar como separada')
    expect(html).not.toContain('modelo_id')
  })
})
