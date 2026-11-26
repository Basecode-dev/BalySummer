import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { SaidaProdutosEquipe } from '@baly/core/resgate/esquemas'

/**
 * S-17 (P-331): "Editar" no lugar de "Mudar nome", na tabela de Produtos participantes, com o nome e a embalagem.
 * Renderizada como o servidor manda ao navegador, com as Server Actions e o roteador dublados (nada é chamado ao
 * renderizar). Quem barra é o serviço e o banco (pgTAP 049 e testes do núcleo).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/gestao', () => ({
  ativarProduto: vi.fn(),
  editarProduto: vi.fn(),
  historicoDoProduto: vi.fn(),
  mudarPontosDoProduto: vi.fn(),
}))

const { Produtos, avisoDaEdicao } = await import('./Produtos.tsx')

const KIDS: SaidaProdutosEquipe[number] = {
  sku: 'kids_limao_200',
  nome: 'Baly Kids Limão',
  embalagem: '220 ml',
  pontos: 3,
  acelerador: false,
  ativo: true,
  qtd_alerta: 12,
  ordem: 502,
  imagem_url: null,
  pontos_alterados: null,
}

describe('Produtos participantes: editar o nome e a embalagem (S-17)', () => {
  test('cada linha tem "Editar" (não mais "Mudar nome") e mostra o nome com a embalagem', () => {
    const html = renderToStaticMarkup(<Produtos itens={[KIDS]} />)
    expect(html).toContain('>Editar</button>')
    expect(html).not.toContain('Mudar nome')
    expect(html).toContain('Baly Kids Limão 220 ml')
  })

  test('o aviso diz o que mudou', () => {
    const base = { nome_antes: 'Baly Kids Limão', nome_depois: 'Baly Kids Limão', embalagem_antes: '200 ml' }
    expect(avisoDaEdicao({ ...base, embalagem_depois: '220 ml' })).toBe('Embalagem alterada.')
    expect(avisoDaEdicao({ ...base, embalagem_depois: '200 ml' })).toBe('O produto já estava assim.')
    expect(avisoDaEdicao({ ...base, nome_depois: 'Baly Kids', embalagem_depois: '200 ml' })).toBe('Nome alterado.')
    expect(avisoDaEdicao({ ...base, nome_depois: 'Baly Kids', embalagem_depois: '220 ml' })).toBe(
      'Nome e embalagem alterados.',
    )
  })
})
