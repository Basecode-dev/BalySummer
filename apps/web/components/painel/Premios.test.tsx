import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { SaidaEstoqueListar } from '@baly/core/resgate/esquemas'

/**
 * Faixas só para o administrador (decisão do responsável): a tela de prêmios renderizada como o servidor manda ao
 * navegador. Sem `adm`, a lista é só leitura (nenhum botão, nenhum formulário) e diz quem altera; com `adm`, os
 * controles aparecem. As Server Actions e o roteador são dublados (nada é chamado ao renderizar).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/gestao', () => ({
  criarPremio: vi.fn(),
  editarPremio: vi.fn(),
  ativarPremio: vi.fn(),
  apagarPremio: vi.fn(),
  pedirUploadImagemPremio: vi.fn(),
  processarImagemPremio: vi.fn(),
  removerImagemPremio: vi.fn(),
}))

const { Premios } = await import('./Premios.tsx')

const base = {
  descricao: null,
  imagem_url: null,
  estoque_total: 50,
  reservado: 0,
  entregue: 0,
  disponivel: 50,
  pct_restante: 100,
  estado: 'disponivel',
  valor_mercado: 89.9,
  por_modelo: false,
  nome_no_estoque: null,
} as const

const ITENS: SaidaEstoqueListar = [
  {
    ...base,
    premio_id: 1,
    nome: 'Copo Baly',
    modelo: 'Copo 500 ml',
    faixa_pontos: 100,
    ativo: true,
    teve_resgate: true,
  },
  {
    ...base,
    premio_id: 2,
    nome: 'Mini cooler',
    modelo: 'Cooler',
    faixa_pontos: 300,
    ativo: false,
    teve_resgate: false,
  },
]

const FRASE = 'Só o administrador e a gestão criam e alteram as faixas.'

describe('prêmios por faixa', () => {
  test('sem adm (auditor, gestão): a lista só para leitura, sem botão nem formulário, com a frase', () => {
    const html = renderToStaticMarkup(<Premios itens={ITENS} podeEditar={false} />)
    expect(html).toContain('Copo Baly')
    expect(html).toContain('Mini cooler')
    expect(html).toContain(FRASE)
    expect(html).not.toContain('<button')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('<dialog')
    for (const rotulo of ['Novo prêmio', 'Editar', 'Ativar', 'Desativar', 'Apagar', 'Criar prêmio', 'Ações']) {
      expect(html).not.toContain(rotulo)
    }
  })

  test('com adm: criar, editar, ativar, desativar e apagar (o nunca usado) aparecem; a frase não', () => {
    const html = renderToStaticMarkup(<Premios itens={ITENS} podeEditar />)
    expect(html).not.toContain(FRASE)
    for (const rotulo of ['Criar prêmio', 'Editar', 'Desativar', 'Ativar', 'Apagar']) expect(html).toContain(rotulo)
    // "Apagar" só no prêmio nunca usado (o segundo).
    expect(html.match(/>Apagar</g)).toHaveLength(1)
  })

  test('brindes_especificacao: a lista mostra a miniatura e a descrição como texto (nada vira HTML)', () => {
    const foto = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/premios/1/x.jpg'
    const comEspecificacao: SaidaEstoqueListar = [
      { ...ITENS[0], descricao: '01 copo <b>Baly</b>\n+ 01 adesivo', imagem_url: foto } as SaidaEstoqueListar[number],
    ]
    const html = renderToStaticMarkup(<Premios itens={comEspecificacao} podeEditar={false} />)
    expect(html).toContain(`src="${foto}"`)
    expect(html).toMatch(/referrerpolicy="no-referrer"/i)
    expect(html).toContain('01 copo &lt;b&gt;Baly&lt;/b&gt;')
    expect(html).not.toContain('<b>Baly</b>')
  })
})
