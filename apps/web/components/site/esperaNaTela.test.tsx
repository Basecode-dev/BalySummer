import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { rotulosDoSite } from '@/lib/mensagens'
import { botaoDoPedido, esperaNaTela, recusaDoPedido } from './respostas.ts'
import { TextoComEspera } from './TextoComEspera.tsx'

/**
 * S-30 (P-382, decisão de 03/12): o "Muitas tentativas" do cadastro e o "Você pediu muitos códigos" da tela do código e
 * da recuperação dizem quanto falta, no formato do bloqueio do login, e a tela do código mostra a saída ("Já tem conta?
 * Entrar · Esqueci a senha"). Antes, o botão chegava a "Reenviar em 43000s" e o aviso dizia "em 1 hora" até no limite
 * do dia.
 */
vi.mock('@/lib/acoes/conta', () => ({ confirmarCadastro: vi.fn(), reenviarCodigo: vi.fn() }))
vi.mock('@/lib/navegacao/area', () => ({ entrarNaArea: vi.fn() }))
vi.mock('@/components/seguranca/Turnstile', () => ({
  Turnstile: ({ acao }: { readonly acao: string }) => <div data-turnstile={acao} />,
}))

const { FormVerificar } = await import('./FormVerificar.tsx')

// O leitor de tela ouve a espera uma vez (o `role="alert"` anunciaria cada segundo, por horas); quem vê, a contagem.
const comEspera = (texto: string, tempo: string) =>
  `<span>${texto} Tente de novo em <b aria-hidden="true">${tempo}</b><span class="sr-only">${tempo}</span>.</span>`

describe('a espera do limite', () => {
  test('limite do formulário e dos códigos: o texto curto e o instante em que libera', () => {
    expect(esperaNaTela({ erro: 'limite_excedido', mensagem: 'x', aguarde_s: 3600 }, 1000)).toEqual({
      texto: 'Muitas tentativas.',
      ate: 3_601_000,
    })
    expect(esperaNaTela({ erro: 'limite_reenvios', mensagem: 'x', aguarde_s: 43_000 }, 0)).toEqual({
      texto: 'Você pediu muitos códigos.',
      ate: 43_000_000,
    })
  })

  test('sem a espera do serviço ou com outro erro: fica o texto de sempre', () => {
    expect(esperaNaTela({ erro: 'limite_excedido', mensagem: 'x' })).toBeNull()
    expect(esperaNaTela({ erro: 'limite_reenvios', mensagem: 'x', aguarde_s: 0 })).toBeNull()
    // O intervalo de 60 s continua no botão ("Reenviar em 54s"); o bloqueio do login tem a contagem própria.
    expect(esperaNaTela({ erro: 'aguarde_reenvio', mensagem: 'x', aguarde_s: 54 })).toBeNull()
    expect(esperaNaTela({ erro: 'acesso_bloqueado', mensagem: 'x', aguarde_s: 900 })).toBeNull()
  })

  test('o texto no formato do bloqueio do login, com as horas, num span (o aviso é flexível)', () => {
    expect(renderToStaticMarkup(<TextoComEspera texto="Muitas tentativas." segundos={3600} />)).toBe(
      comEspera('Muitas tentativas.', '1:00:00'),
    )
    expect(renderToStaticMarkup(<TextoComEspera texto="Você pediu muitos códigos." segundos={43_000} />)).toBe(
      comEspera('Você pediu muitos códigos.', '11:56:40'),
    )
    expect(renderToStaticMarkup(<TextoComEspera texto="Muitas tentativas." segundos={872} />)).toBe(
      comEspera('Muitas tentativas.', '14:32'),
    )
  })

  test('aceite web 2: "Crie sua conta" com limite_excedido e 3600 → "Muitas tentativas. Tente de novo em 1:00:00."', () => {
    const espera = esperaNaTela({ erro: 'limite_excedido', mensagem: 'x', aguarde_s: 3600 }, 0)
    expect(espera).not.toBeNull()
    expect(renderToStaticMarkup(<TextoComEspera texto={espera?.texto ?? ''} segundos={3600} />)).toBe(
      comEspera('Muitas tentativas.', '1:00:00'),
    )
  })

  test.each([
    ['FormCadastro', 'esperaNaTela('],
    ['FormVerificar', 'recusaDoPedido('],
    ['FormRecuperar', 'recusaDoPedido('],
  ])('%s mostra a espera do limite, remontada a cada espera nova', (tela, decide) => {
    const fonte = readFileSync(join(import.meta.dirname, `${tela}.tsx`), 'utf8')
    expect(fonte).toContain(decide)
    expect(fonte).toContain('<TextoComEspera key={espera.ate}')
  })
})

describe('o pedido de código (tela do código e "Esqueci a senha")', () => {
  test('aceite web 3 e 4: limite_reenvios com 43000 → o aviso com 11:56:40 e "Reenviar código", desabilitado', () => {
    const recusa = recusaDoPedido({ erro: 'limite_reenvios', mensagem: 'x', aguarde_s: 43_000 }, 0)
    // A espera vai ao aviso, e a contagem do botão não muda (antes: "Reenviar em 43000s").
    expect(recusa).toEqual({ espera: { texto: 'Você pediu muitos códigos.', ate: 43_000_000 }, reenviarEm: null })
    const botao = botaoDoPedido(0, 43_000, false)
    expect(botao).toEqual({ contagem: null, desabilitado: true })
    expect(rotulosDoSite.reenviar_codigo).toBe('Reenviar código')
    expect(renderToStaticMarkup(<TextoComEspera texto={recusa.espera?.texto ?? ''} segundos={43_000} />)).toBe(
      comEspera('Você pediu muitos códigos.', '11:56:40'),
    )
  })

  test('os 60 s continuam no botão ("Reenviar em 54s"); sem a espera, fica o texto do serviço', () => {
    expect(recusaDoPedido({ erro: 'aguarde_reenvio', mensagem: 'x', aguarde_s: 54 }, 1000)).toEqual({
      espera: null,
      reenviarEm: 55_000,
    })
    expect(botaoDoPedido(54, 0, false)).toEqual({ contagem: 54, desabilitado: true })
    expect(recusaDoPedido({ erro: 'limite_reenvios', mensagem: 'x' }, 0)).toEqual({ espera: null, reenviarEm: null })
    expect(recusaDoPedido({ erro: 'erro_interno', mensagem: 'x' }, 0)).toEqual({ espera: null, reenviarEm: null })
  })

  test('o botão volta quando as duas contagens acabam; enquanto envia, fica travado', () => {
    expect(botaoDoPedido(0, 0, false)).toEqual({ contagem: null, desabilitado: false })
    expect(botaoDoPedido(0, 0, true)).toEqual({ contagem: null, desabilitado: true })
  })

  test.each(['FormVerificar', 'FormRecuperar'])('%s decide o botão por botaoDoPedido', (tela) => {
    const fonte = readFileSync(join(import.meta.dirname, `${tela}.tsx`), 'utf8')
    expect(fonte).toContain('botaoDoPedido(segundos, segundosDaEspera,')
    expect(fonte).toContain('disabled={botao.desabilitado}')
  })

  test('"Esqueci a senha": trocar o e-mail tira a espera (o limite é por caixa de e-mail)', () => {
    const fonte = readFileSync(join(import.meta.dirname, 'FormRecuperar.tsx'), 'utf8')
    expect(fonte).toMatch(
      /setEmail\(e\.target\.value\)\s+if \(erros\.email !== undefined\) setErros\(\{\}\)[\s\S]{0,200}?setEspera\(null\)/,
    )
  })
})

describe('tela do código: a saída aparece sempre', () => {
  test('rodapé "Já tem conta? Entrar · Esqueci a senha", depois do limite dos reenvios', () => {
    const html = renderToStaticMarkup(<FormVerificar />)
    const rodape =
      /<p class="[^"]*formulario__rodape[^"]*">Já tem conta\? <a href="\/entrar">Entrar<\/a> · <a href="\/recuperar-senha">Esqueci a senha<\/a><\/p>/
    expect(html).toMatch(rodape)
    expect(html.indexOf('60 segundos entre reenvios, até 3 por hora.')).toBeLessThan(html.search(rodape))
  })
})
