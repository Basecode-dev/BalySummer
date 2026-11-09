import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/** 09/11, decisão do responsável: as dúvidas da página inicial ficam só com "Ler o regulamento", sem "Falar no WhatsApp". */
describe('página inicial: ações das dúvidas', () => {
  test('sem o botão "Falar no WhatsApp"; o "Ler o regulamento" continua', () => {
    const pagina = readFileSync(join(import.meta.dirname, '..', '..', 'app', '(site)', 'page.tsx'), 'utf8')
    expect(pagina).not.toContain('cta-whatsapp')
    expect(pagina).not.toContain('Falar no WhatsApp')
    expect(pagina).toContain('cta-regulamento.svg')
  })
})
