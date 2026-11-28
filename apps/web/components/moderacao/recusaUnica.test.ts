import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { MOTIVOS_INTERNOS, TEXTOS_DOS_MOTIVOS_INTERNOS } from '@baly/core/moderacao/esquemas'

/**
 * 10/11, pedido da Baly (decisão do responsável): o participante não vê motivo; o banco grava o motivo genérico
 * (`recusa_unica`). S-24 (27/11, decisão do responsável com a Baly): ao recusar, o auditor escolhe um **motivo interno**
 * da lista do núcleo, que só a equipe vê; sem ele, o "Recusar cupom" fica desligado (e o serviço responde
 * `motivo_obrigatorio`). O painel não manda mais o id do motivo genérico.
 */
const WEB = join(import.meta.dirname, '..', '..')
const ler = (...partes: string[]) => readFileSync(join(WEB, ...partes), 'utf8')

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
const { FormDaRecusa } = await import('./FormDaRecusa.tsx')

describe('recusa com o motivo interno', () => {
  test('a janela "Recusar cupom": os seis motivos do núcleo, nenhum escolhido, e o botão desligado até escolher', () => {
    const html = renderToStaticMarkup(createElement(FormDaRecusa, { enviando: false, aoRecusar: vi.fn() }))
    for (const m of MOTIVOS_INTERNOS) {
      expect(html).toContain(`value="${m}"`)
      expect(html).toContain(TEXTOS_DOS_MOTIVOS_INTERNOS[m])
    }
    expect(html).not.toContain('checked=""')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Recusar cupom<\/button>/)
    expect(html).toContain('role="radiogroup"')
    expect(html).toContain('O participante vê só que o cupom foi recusado, sem motivo')
  })

  test('o cupom aberto manda o motivo escolhido (nunca o id do genérico) e não lê mais a lista de motivos', () => {
    const cupom = ler('components', 'moderacao', 'CupomAberto.tsx')
    expect(cupom).toContain('<FormDaRecusa')
    expect(cupom).not.toContain('motivo_id')
    expect(cupom).not.toContain('motivoDaRecusa')
    expect(cupom).not.toContain('motivoSugerido')
    const pagina = ler('app', 'admin', '(painel)', 'moderacao', '[id]', 'page.tsx')
    expect(pagina).not.toContain('lerMotivos')
  })

  test('o histórico do participante não mostra o motivo da recusa', () => {
    const lista = ler('components', 'app', 'ListaDeNotas.tsx')
    expect(lista).not.toContain('nota.motivo')
    expect(lista).not.toContain('motivo_interno')
    expect(lista).not.toMatch(/>\s*Motivo:/)
    // S-23: a tela do cupom do participante também não (o serviço dele nem traz o motivo interno).
    expect(ler('app', 'app', 'historico', 'cupom', '[protocolo]', 'page.tsx')).not.toMatch(/motivo_interno|INTERNOS/)
  })
})
