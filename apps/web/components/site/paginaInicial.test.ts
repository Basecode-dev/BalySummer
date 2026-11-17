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

/**
 * S-12 (regulamento vs3, 17/11): a concessão do brinde é automática ("independentemente de solicitação de resgate",
 * 8.7), a entrega é pelos Correios (9.1) e os 30 dias contam da confirmação da faixa (9.2). As dúvidas, a lista de
 * prêmios e o "O que mudou" do aceite repetem o regulamento: nenhum texto pede para confirmar o resgate.
 */
describe('textos do site no regulamento vs3 (S-12)', () => {
  const RAIZ = join(import.meta.dirname, '..', '..')
  /** O código da tela sem os comentários (que podem citar o texto antigo), com os espaços juntados. */
  const texto = (...caminho: string[]) =>
    readFileSync(join(RAIZ, ...caminho), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\s+/g, ' ')

  test('página inicial, "Como recebo o brinde?": concessão automática, endereço e celular no Perfil', () => {
    const pagina = texto('app', '(site)', 'page.tsx')
    expect(pagina).not.toContain('confirme o resgate')
    expect(pagina).not.toContain('depois da confirmação.')
    expect(pagina).toContain(
      'O brinde é concedido automaticamente quando você atinge a faixa, sem precisar pedir. Mantenha o endereço e o ' +
        'celular atualizados no seu Perfil: o envio é pelos Correios, sem custo de frete, com postagem em até 30 dias ' +
        'da confirmação da faixa.',
    )
  })

  test('lista de prêmios: postagem contada da confirmação da faixa, não do resgate', () => {
    const pagina = texto('app', '(site)', 'premios', 'page.tsx')
    expect(pagina).not.toContain('confirmação do resgate')
    expect(pagina).toContain('Frete grátis, com postagem em até 30 dias da confirmação da faixa.')
  })

  test('aceite do regulamento ("O que mudou"): as mudanças da vs3, sem os 10 dias úteis nem confirmar o resgate', () => {
    const pagina = texto('app', 'app', 'termos', 'page.tsx')
    expect(pagina).not.toContain('10 dias úteis')
    expect(pagina).not.toContain('confirme o resgate')
    expect(pagina).not.toContain('Os demais itens não mudaram')
    expect(pagina).toContain('concessão automática a cada faixa atingida, sem solicitação de resgate')
    expect(pagina).toContain('só pelos Correios (PAC), com até 3 tentativas de entrega')
  })

  test('área do participante: nenhum "Confirmar entrega" nem "confirme o resgate"', () => {
    for (const caminho of [
      ['app', 'app', 'page.tsx'],
      ['app', 'app', 'brindes', 'page.tsx'],
      ['components', 'premios', 'Recompensas.tsx'],
      ['components', 'premios', 'ListaDeBrindes.tsx'],
      ['components', 'app', 'JanelaEndereco.tsx'],
    ]) {
      const fonte = texto(...caminho)
      expect(fonte, caminho.join('/')).not.toMatch(/>\s*Confirmar entrega\s*</)
      expect(fonte, caminho.join('/')).not.toContain('confirme o resgate')
      expect(fonte, caminho.join('/')).not.toContain('Confirme o endereço')
    }
  })
})
