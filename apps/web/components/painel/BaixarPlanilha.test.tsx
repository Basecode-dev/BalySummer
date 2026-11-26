import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

/**
 * S-19 (P-341): o botão "Baixar planilha" da tela de Entregas, renderizado como o servidor manda ao navegador, com a
 * Server Action e o roteador dublados (nada é chamado ao renderizar). O CSV, o papel e o limite são do serviço e do
 * banco (planilha.test.ts do núcleo e pgTAP 051).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/logistica', () => ({ baixarPlanilha: vi.fn() }))

const { BaixarPlanilha, textoDoDownload } = await import('./BaixarPlanilha.tsx')

describe('Entregas: baixar a planilha (S-19)', () => {
  test('o botão, com o que a planilha tem (sem CPF)', () => {
    const html = renderToStaticMarkup(<BaixarPlanilha />)
    expect(html).toContain('>Baixar planilha (CSV)</button>')
    expect(html).toContain('sem CPF')
  })

  test('o aviso: quantos, o corte e o cuidado com o arquivo', () => {
    expect(textoDoDownload(1, false)).toBe(
      'Planilha com 1 brinde baixada. Ela tem dados pessoais: use só para a entrega e apague o arquivo depois do envio.',
    )
    expect(textoDoDownload(5000, true)).toContain('Planilha com 5.000 brindes baixada. Só os 5.000 de prazo mais perto')
  })
})
