import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { executorDaCli } from './executor.ts'

const RAIZ = join(import.meta.dirname, '..', '..', '..', '..')
// Sem arquivo de ambiente: nenhum destes comandos chega à rede.
const executar = executorDaCli(RAIZ, { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot })

describe('executorDaCli: a própria CLI num processo próprio', () => {
  test('sem argumentos, a ajuda lista o roteiro e sai com 0', async () => {
    const r = await executar({ args: [] })
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain('pnpm cli roteiro <n> [--json]')
    expect(r.ms).toBeGreaterThan(0)
  })

  test('roteiro que não existe: erro de uso na saída de erro, código 1', async () => {
    const r = await executar({ args: ['roteiro', '9'] })
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('O roteiro 9 não existe. Disponíveis: 1, 2, 3, 4, 5, painel.')
    expect(r.saida).toBe('')
  })

  test('as variáveis da chamada chegam ao processo da CLI', async () => {
    const r = await executar({ args: ['roteiro', '1'], env: { BALY_ENV_FILE: 'caminho-relativo.env' } })
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('BALY_ENV_FILE precisa ser um caminho absoluto.')
  })
})
