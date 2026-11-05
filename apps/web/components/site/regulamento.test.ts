import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * O regulamento oficial é publicado sem nenhuma alteração (decisão do responsável). A página `/regulamento` transcreve
 * esta versão (vs1, mandada pela Baly em 05/11/2026): se o PDF mudar, a transcrição tem de ser refeita e este hash,
 * atualizado junto.
 */
const SHA256_DO_REGULAMENTO_VS1 = '92313a104bb48925f70e0fe8281a9e5232598c90f36a51fee8f77edff5124db3'

describe('regulamento oficial publicado', () => {
  test('public/regulamento.pdf é a versão vs1, byte a byte', () => {
    const pdf = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'regulamento.pdf'))
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(SHA256_DO_REGULAMENTO_VS1)
  })
})
