import { describe, expect, test } from 'vitest'
import type { CenarioExecutado } from './ataque.ts'
import { formatarAtaques } from './ataque.ts'

const bloqueado: CenarioExecutado = { id: 'a', ataque: 'Ataque A', bloqueado: true, evidencia: 'recusado' }
const passou: CenarioExecutado = { id: 'b', ataque: 'Ataque B', bloqueado: false, evidencia: 'aceito' }
const foraDoAmbiente: CenarioExecutado = {
  id: 'c',
  ataque: 'Ataque C',
  bloqueado: true,
  naoSeAplica: true,
  evidencia: 'sem API neste ambiente',
}

describe('formatarAtaques', () => {
  test('marca cada cenário e resume quando todos foram bloqueados', () => {
    expect(formatarAtaques('fase9', [bloqueado, bloqueado])).toBe(
      [
        'Ataques da fase9',
        '  ✓ bloqueado  Ataque A',
        '      recusado',
        '  ✓ bloqueado  Ataque A',
        '      recusado',
        '',
        'Todos os 2 ataques tentados foram bloqueados.',
      ].join('\n'),
    )
  })

  test('destaca o ataque que passou', () => {
    const saida = formatarAtaques('fase9', [bloqueado, passou])
    expect(saida).toContain('  ✗ PASSOU  Ataque B')
    expect(saida.split('\n').at(-1)).toBe('1 de 2 ataques PASSARAM. A fase não avança assim.')
  })

  test('cenário que não pôde ser tentado não conta como bloqueado', () => {
    const saida = formatarAtaques('fase9', [bloqueado, foraDoAmbiente])
    expect(saida).toContain('  – não se aplica  Ataque C')
    expect(saida).not.toContain('✓ bloqueado  Ataque C')
    expect(saida.split('\n').at(-1)).toBe(
      'Todos os 1 ataques tentados foram bloqueados (1 não se aplica a este ambiente).',
    )
  })
})
