import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cx } from './colega.ts'

/**
 * S-11 (P-304): o Perfil e as Recompensas renderizados como o servidor manda ao navegador, com as leituras, as Server
 * Actions, o roteador e o Turnstile dublados (nada é chamado de verdade). No cartão "Meus dados", o botão "Editar meus
 * dados" e a frase que agora cita só o CPF; o endereço com o botão visível "Alterar endereço" (ou "Cadastrar
 * endereço"); nas Recompensas, o atalho para o endereço do perfil. Com duas janelas de endereço na mesma página
 * (o atalho e a "Confirmar entrega"), nenhum id se repete e todo rótulo aponta para um campo que existe.
 */
const leituras = vi.hoisted(() => ({ perfil: vi.fn(), endereco: vi.fn(), regras: vi.fn() }))
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/dados/participante', () => ({
  lerPerfil: leituras.perfil,
  lerEndereco: leituras.endereco,
  lerRegras: leituras.regras,
}))
vi.mock('@/lib/servicos', () => ({ lerNonce: () => Promise.resolve(undefined) }))
vi.mock('@/lib/acoes/perfil', () => ({
  alterarDadosAcao: vi.fn(),
  alterarMarketingAcao: vi.fn(),
  buscarCepAcao: vi.fn(),
  definirEnderecoAcao: vi.fn(),
}))
vi.mock('@/lib/acoes/sessao', () => ({ sairAcao: vi.fn() }))
vi.mock('@/components/premios/confirmarResgate', () => ({ confirmarResgate: vi.fn() }))
vi.mock('@/components/seguranca/Turnstile', () => ({
  Turnstile: ({ acao }: { readonly acao: string }) => <div data-turnstile={acao} />,
}))

const { default: Perfil } = await import('../../app/app/perfil/page.tsx')
const { EnderecoDoPerfil } = await import('./EnderecoDoPerfil.tsx')
const { Recompensas } = await import('../premios/Recompensas.tsx')

const RESUMO = 'Rua S*********, 1* · Centro · Tubarão/SC · CEP 88703-***'

const PERFIL = {
  nome: 'Ana Sintética',
  cpf: '***.982.247-**',
  nascimento: '1990-03-05',
  email: 'ana@teste.local',
  celular: '(48) 9****-0000',
  email_confirmado: true,
  marketing: false,
  pedidos_lgpd: [],
}

async function perfil(cadastrado: boolean): Promise<string> {
  leituras.perfil.mockResolvedValueOnce({ ok: true, dados: PERFIL })
  leituras.endereco.mockResolvedValueOnce({
    ok: true,
    dados: cadastrado
      ? { cadastrado: true, resumo: RESUMO, atualizado_em: '2026-11-13T10:00:00Z' }
      : { cadastrado: false, resumo: null, atualizado_em: null },
  })
  leituras.regras.mockResolvedValueOnce({ ok: true, dados: { suporte_url: null } })
  return renderToStaticMarkup((await Perfil()) as ReactElement)
}

/** Ids repetidos e rótulos (`for`, `aria-labelledby`, `aria-describedby`) que apontam para um id que não existe. */
function idsQuebrados(html: string): { repetidos: string[]; soltos: string[] } {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? '')
  const repetidos = ids.filter((id, i) => ids.indexOf(id) !== i)
  const referencias = [...html.matchAll(/\s(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g)].flatMap((m) =>
    (m[1] ?? '').split(' '),
  )
  return { repetidos, soltos: referencias.filter((id) => !ids.includes(id)) }
}

const botao = (texto: string) =>
  new RegExp(`<button[^>]*class="${cx('botao botao--contorno botao--peq')}"[^>]*>${texto}</button>`)

beforeEach(() => {
  leituras.perfil.mockReset()
  leituras.endereco.mockReset()
  leituras.regras.mockReset()
})

describe('Perfil: cartão "Meus dados"', () => {
  test('o botão "Editar meus dados" e a frase que cita só o CPF (a primeira frase do colega fica)', async () => {
    const html = await perfil(true)
    expect(html).toMatch(botao('Editar meus dados'))
    expect(html).toContain(
      'Mantenha seus dados atualizados para receber as recompensas. Para corrigir o CPF, fale com o atendimento.',
    )
    expect(html).not.toContain('Para alterar nome, CPF ou data de nascimento')
  })

  test('a janela recebe o nome e o nascimento que a página já mostra (nada novo sai do servidor)', async () => {
    const html = await perfil(true)
    expect(html).toContain('<dd>05/03/1990</dd>')
    expect(html).toMatch(/<input[^>]*name="nome"[^>]*value="Ana Sintética"/)
    expect(html).toMatch(/<input[^>]*name="nascimento"[^>]*value="05\/03\/1990"/)
    expect(html).not.toMatch(/<input[^>]*name="celular"[^>]*value="\(48\)/)
  })

  test('o endereço: resumo mascarado e o botão visível "Alterar endereço"; sem endereço, "Cadastrar endereço"', async () => {
    const com = await perfil(true)
    expect(com).toContain(RESUMO)
    expect(com).toMatch(botao('Alterar endereço'))
    const sem = await perfil(false)
    expect(sem).toContain('Nenhum endereço cadastrado')
    expect(sem).toMatch(botao('Cadastrar endereço'))
    expect(sem).not.toContain('>Cadastrar<')
  })

  test('as duas janelas (dados e endereço) na mesma página: nenhum id repetido, nenhum rótulo solto', async () => {
    expect(idsQuebrados(await perfil(true))).toEqual({ repetidos: [], soltos: [] })
  })
})

describe('linha do endereço (EnderecoDoPerfil)', () => {
  test('com e sem endereço', () => {
    expect(renderToStaticMarkup(<EnderecoDoPerfil resumo={RESUMO} nonce={undefined} />)).toMatch(
      botao('Alterar endereço'),
    )
    expect(renderToStaticMarkup(<EnderecoDoPerfil resumo={null} nonce={undefined} />)).toMatch(
      botao('Cadastrar endereço'),
    )
  })
})

describe('Recompensas: atalho para o endereço do perfil', () => {
  const recompensas = (endereco: string | null, falha: string | null = null) =>
    renderToStaticMarkup(
      <Recompensas faixas={[]} pontos={0} enderecoCadastrado={endereco} falhaDoEndereco={falha} nonce={undefined} />,
    )

  test('o resumo do endereço do perfil e o botão "Alterar endereço"', () => {
    const html = recompensas(RESUMO)
    expect(html).toContain(RESUMO)
    expect(html).toMatch(botao('Alterar endereço'))
    expect(recompensas(null)).toMatch(botao('Cadastrar endereço'))
  })

  test('a leitura do endereço falhou: a mensagem, sem "Nenhum endereço cadastrado" nem botão (como no Perfil)', () => {
    const html = recompensas(null, 'Instabilidade momentânea. Tente de novo em instantes.')
    expect(html).toContain('Instabilidade momentânea. Tente de novo em instantes.')
    expect(html).not.toContain('Nenhum endereço cadastrado')
    expect(html).not.toMatch(botao('Cadastrar endereço'))
    expect(html).not.toMatch(botao('Alterar endereço'))
  })

  test('duas janelas de endereço (o atalho e a "Confirmar entrega"): nenhum id repetido, nenhum rótulo solto', () => {
    const html = recompensas(RESUMO)
    expect(html.match(/<dialog/g)).toHaveLength(2)
    expect(idsQuebrados(html)).toEqual({ repetidos: [], soltos: [] })
  })
})
