import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { UFS as UFS_DO_ENDERECO } from '../endereco/esquemas.ts'
import { UFS } from '../resgate/esquemas.ts'

const PACOTE = resolve(import.meta.dirname, '..', '..', 'package.json')
const exportacoes = (JSON.parse(readFileSync(PACOTE, 'utf8')) as { exports: Record<string, string> }).exports

describe('exportações de @baly/core', () => {
  test('toda exportação aponta para um arquivo que existe', () => {
    for (const [nome, alvo] of Object.entries(exportacoes)) {
      expect(existsSync(resolve(PACOTE, '..', alvo)), `${nome} → ${alvo}`).toBe(true)
    }
  })

  test('P-092: o endereço (frente U) sai por @baly/core/endereco e, puro para a tela, por /esquemas', () => {
    expect(exportacoes['./endereco']).toBe('./src/endereco/index.ts')
    expect(exportacoes['./endereco/esquemas']).toBe('./src/endereco/esquemas.ts')
  })

  test('P-092: o resgate usa a mesma lista de UFs do endereço (uma fonte só)', () => {
    expect(UFS).toBe(UFS_DO_ENDERECO)
  })
})
