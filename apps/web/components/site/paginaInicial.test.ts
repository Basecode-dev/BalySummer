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

  // 10/11, pedido da Baly: o auditor só recusa, sem motivo; a dúvida que falava do motivo e do reenvio sai.
  test('sem a dúvida "Meu cupom foi recusado", e as dúvidas numeradas em sequência', () => {
    const pagina = readFileSync(join(import.meta.dirname, '..', '..', 'app', '(site)', 'page.tsx'), 'utf8')
    expect(pagina).not.toContain('Meu cupom foi recusado')
    expect(pagina).not.toContain('Você vê o motivo no histórico')
    const numeros = [...pagina.matchAll(/<Gaveta numero="(\d+)"/g)].map((m) => Number(m[1]))
    expect(numeros.length).toBeGreaterThan(0)
    expect(numeros).toEqual(numeros.map((_, i) => i + 1))
  })
})
