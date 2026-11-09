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

  // 08/11, decisão do responsável: o 13.8 da vs1 dava sac@baly.com.br como canal da LGPD, e esse não é o SAC da Baly.
  // O item saiu da página (o 13.9 virou 13.8) e o e-mail não aparece em nenhuma tela; o PDF vs1 ainda o traz (P-268).
  test('nenhuma tela cita o e-mail sac@baly.com.br, e a seção 13 vai até o 13.8', () => {
    const raiz = join(import.meta.dirname, '..', '..')
    const regulamento = readFileSync(join(raiz, 'app', '(site)', 'regulamento', 'page.tsx'), 'utf8')
    const termos = readFileSync(join(raiz, 'app', 'app', 'termos', 'page.tsx'), 'utf8')
    expect(regulamento).not.toContain('sac@baly')
    expect(termos).not.toContain('sac@baly')
    expect(regulamento).toContain('<I n="13.8.">')
    expect(regulamento).not.toContain('<I n="13.9.">')
  })
})
