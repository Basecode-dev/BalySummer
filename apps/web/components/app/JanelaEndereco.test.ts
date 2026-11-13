import { describe, expect, test, vi } from 'vitest'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { conta } from '@baly/core/conta'
import type { AcaoTurnstile, Dependencias } from '@baly/core/nucleo'
import { resgate } from '@baly/core/resgate'

/**
 * A janela do endereço serve a dois serviços com Turnstile de ações diferentes. Até 13/11 ela mandava sempre a ação
 * `endereco`, e o "Confirmar entrega" falhava na produção com `captcha_invalido` (a chave de teste do dev não devolve
 * ação e escondia o erro). O teste pergunta a cada serviço do núcleo qual ação ele exige e compara com a da janela.
 */
vi.mock('@/lib/acoes/perfil', () => ({ buscarCepAcao: vi.fn(), definirEnderecoAcao: vi.fn() }))
vi.mock('@/components/premios/confirmarResgate', () => ({ confirmarResgate: vi.fn() }))

const { acaoDoTurnstileDaJanela } = await import('./JanelaEndereco.tsx')

/** A ação que o serviço pede ao verificador: o dublê recusa o token, e o serviço para antes da sessão e do banco. */
async function acaoExigida(
  servico: (deps: Dependencias, chamada: Parameters<typeof resgate.confirmar>[1]) => Promise<unknown>,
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
const RECOMPENSA = { nome: 'Ioiô', faixa: 50, descricao: null, imagem: null, protocolo: null, id: 1 }

describe('ação do Turnstile da janela do endereço', () => {
  test('"Alterar" do perfil: a mesma ação que conta.definirEndereco exige', async () => {
    const exigida = await acaoExigida(conta.definirEndereco, { endereco: ENDERECO, senha: 'senha-de-teste' })
    expect(exigida).toBe('endereco')
    expect(acaoDoTurnstileDaJanela(null)).toBe(exigida)
  })

  test('"Confirmar entrega": a mesma ação que resgate.confirmar exige (não a do endereço)', async () => {
    const exigida = await acaoExigida(resgate.confirmar, { id: 1, celular: '48999990000', senha: 'senha-de-teste' })
    expect(exigida).toBe('resgate')
    expect(acaoDoTurnstileDaJanela(RECOMPENSA)).toBe(exigida)
  })
})
