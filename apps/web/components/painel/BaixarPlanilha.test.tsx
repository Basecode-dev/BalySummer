import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

/**
 * S-19 (P-341) e S-32 (P-397): o botão "Baixar planilha" da tela de Entregas, renderizado como o servidor manda ao navegador, com a
 * Server Action e o roteador dublados (nada é chamado ao renderizar). O CSV, o papel e o limite são do serviço e do
 * banco (planilha.test.ts do núcleo e pgTAP 051).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/logistica', () => ({ baixarPlanilha: vi.fn() }))

const { BaixarPlanilha, textoDoDownload } = await import('./BaixarPlanilha.tsx')

describe('Entregas: baixar a planilha (S-19)', () => {
  test('o botão diz o que vem: a situação do filtro e onde há CPF, celular e endereço', () => {
    const html = renderToStaticMarkup(<BaixarPlanilha status="enviado" />)
    expect(html).toContain('>Baixar planilha (CSV)</button>')
    expect(html).toContain('situação escolhida no filtro')
    expect(html).toContain('CPF, celular e endereço só nos que faltam enviar')
    expect(html).not.toContain('sem CPF')
  })

  test('o aviso: quantos, o corte e o cuidado com o arquivo', () => {
    expect(textoDoDownload(1, false, 'aprovado')).toBe(
      'Planilha com 1 brinde baixada. Ela tem dados pessoais: use só para a entrega e apague o arquivo depois de usar.',
    )
    for (const status of ['aprovado', 'separado'] as const) {
      expect(textoDoDownload(5000, true, status)).toContain(
        'Planilha com 5.000 brindes baixada. Só os 5.000 de prazo mais perto: envie estes e baixe de novo.',
      )
    }
    expect(textoDoDownload(5000, true, 'enviado')).toContain('Só os 5.000 mais recentes.')
    expect(textoDoDownload(5000, true, undefined)).toContain(
      'Só 5.000 cabem: primeiro os que faltam enviar, depois os envios mais recentes. Para ver os outros, filtre por situação.',
    )
  })
})
