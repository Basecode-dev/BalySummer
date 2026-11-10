import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * 10/11, pedido da Baly (decisão do responsável): o auditor só recusa, sem escolher motivo, e o participante não vê
 * motivo. O painel manda sempre o motivo genérico (`motivoDaRecusa`, migração `recusa_unica`).
 */
const WEB = join(import.meta.dirname, '..', '..')
const ler = (...partes: string[]) => readFileSync(join(WEB, ...partes), 'utf8')

describe('recusa sem motivo', () => {
  test('o painel não oferece motivos: a janela "Recusar cupom" só confirma e manda o genérico', () => {
    const cupom = ler('components', 'moderacao', 'CupomAberto.tsx')
    expect(cupom).toContain('motivoDaRecusa(motivos)')
    expect(cupom).toContain('motivo_id: recusa.id')
    expect(cupom).not.toContain('motivos.map(')
    expect(cupom).not.toContain('motivoSugerido')
  })

  test('o histórico do participante não mostra o motivo da recusa', () => {
    const lista = ler('components', 'app', 'ListaDeNotas.tsx')
    expect(lista).not.toContain('nota.motivo')
    expect(lista).not.toMatch(/>\s*Motivo:/)
  })
})
