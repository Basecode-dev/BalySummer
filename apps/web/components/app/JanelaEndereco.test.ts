import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { conta } from '@baly/core/conta'
import { ACOES_TURNSTILE } from '@baly/core/nucleo'
import type { AcaoTurnstile, Dependencias } from '@baly/core/nucleo'

/**
 * A janela do endereço do perfil. P-305 (13/11): a janela mandava uma ação do Turnstile diferente da que o serviço
 * exigia, e só a produção falhava (`captcha_invalido`: a chave de teste do dev não devolve a ação). O teste pergunta ao
 * serviço do núcleo qual ação ele exige e compara com a da janela. S-12 (regulamento vs3, 17/11): saiu o modo
 * "Confirmar entrega" (com a ação `resgate`, que também saiu do núcleo); a janela só salva o endereço do perfil.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/perfil', () => ({ buscarCepAcao: vi.fn(), definirEnderecoAcao: vi.fn() }))
vi.mock('@/components/seguranca/Turnstile', () => ({ Turnstile: () => null }))

const { ACAO_DO_TURNSTILE_DA_JANELA, JanelaEndereco } = await import('./JanelaEndereco.tsx')

/** A ação que o serviço pede ao verificador: o dublê recusa o token, e o serviço para antes da sessão e do banco. */
async function acaoExigida(
  servico: (deps: Dependencias, chamada: Parameters<typeof conta.definirEndereco>[1]) => Promise<unknown>,
  entrada: Record<string, unknown>,
): Promise<AcaoTurnstile | undefined> {
  let pedida: AcaoTurnstile | undefined
  const turnstile: Dependencias['turnstile'] = ({ acao }) => {
    pedida = acao
    return Promise.resolve({ ok: false, erro: 'captcha_invalido' })
  }
  const deps = { turnstile } as unknown as Dependencias
  await servico(deps, {
    entrada: { ...entrada, turnstile: 'token-de-teste' },
    token: null,
    ctx: { ip: criarIpConfiavel('203.0.113.7'), user_agent: 'teste/1.0', aparelho: null },
  })
  return pedida
}

const ENDERECO = {
  cep: '88700-000',
  logradouro: 'Rua Teste',
  numero: '10',
  bairro: 'Centro',
  cidade: 'Tubarão',
  uf: 'SC',
}

describe('janela do endereço do perfil', () => {
  test('ação do Turnstile: a mesma que conta.definirEndereco exige', async () => {
    const exigida = await acaoExigida(conta.definirEndereco, { endereco: ENDERECO, senha: 'senha-de-teste' })
    expect(exigida).toBe('endereco')
    expect(ACAO_DO_TURNSTILE_DA_JANELA).toBe(exigida)
  })

  test('S-12: a ação do resgate saiu do núcleo (sem "Confirmar entrega", nada mais a confirmar)', () => {
    expect(ACOES_TURNSTILE).not.toContain('resgate')
  })

  test('só o endereço e a senha: sem "Confirmar entrega", sem campo de celular e sem "Entrega confirmada!"', () => {
    const html = renderToStaticMarkup(
      createElement(JanelaEndereco, { aberta: true, aoFechar: vi.fn(), nonce: undefined }),
    )
    expect(html).toContain('Endereço de entrega')
    expect(html).toContain('<span>Endereço</span>')
    expect(html).toContain('<span>Confirmar</span>')
    expect(html).not.toContain('Recompensa')
    expect(html).not.toContain('Confirmar entrega')
    expect(html).not.toContain('Entrega confirmada')
    expect(html).not.toMatch(/name="celular"/)
    expect(html).toMatch(/name="senha"/)
    expect(html).toContain('postagem em até 30 dias da confirmação da faixa')
    expect(html).not.toContain('após a confirmação')
  })
})
