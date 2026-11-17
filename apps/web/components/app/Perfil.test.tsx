import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cx } from './colega.ts'

/**
 * S-11 (P-304): o Perfil e as Recompensas renderizados como o servidor manda ao navegador, com as leituras, as Server
 * Actions, o roteador e o Turnstile dublados (nada é chamado de verdade). No cartão "Meus dados", o botão "Editar meus
 * dados" e a frase que agora cita só o CPF; o endereço com o botão visível "Alterar endereço" (ou "Cadastrar
 * endereço"); nas Recompensas, o atalho para o endereço do perfil. Nenhum id se repete e todo rótulo aponta para um
 * campo que existe. S-12 (regulamento vs3): nas Recompensas, sem "Confirmar entrega"; o brinde que aguarda o endereço e
 * o celular leva ao Perfil, e os outros mostram o andamento (o não entregue, sem reenvio).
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

  test('S-12: só a janela do atalho (sem a do "Confirmar entrega"); nenhum id repetido, nenhum rótulo solto', () => {
    const html = recompensas(RESUMO)
    expect(html.match(/<dialog/g)).toHaveLength(1)
    expect(idsQuebrados(html)).toEqual({ repetidos: [], soltos: [] })
  })
})

describe('Recompensas: o brinde no regulamento vs3 (S-12)', () => {
  const faixa = (pontos: number, brinde: { status: string; correcao?: string | null } | null) => ({
    chave: `f${String(pontos)}`,
    nome: `Brinde de ${String(pontos)}`,
    faixa_pontos: pontos,
    descricao: null,
    imagem_url: null,
    atingida: true,
    brinde: brinde === null ? null : { protocolo: `BALY-2026-0000${String(pontos)}`, ...brinde },
  })
  const grade = (faixas: ReturnType<typeof faixa>[]) =>
    renderToStaticMarkup(
      <Recompensas faixas={faixas} pontos={200} enderecoCadastrado={null} falhaDoEndereco={null} nonce={undefined} />,
    )
  const perfilLink = new RegExp(
    `<a class="${cx('botao botao--destaque botao--bloco')}" href="/app/perfil">Completar o perfil</a>`,
  )

  test('aguardando: "Aguardando endereço e celular", o que falta e o atalho para o Perfil; nada de confirmar', () => {
    const html = grade([faixa(30, { status: 'disponivel' })])
    expect(html).toContain(
      `<span class="${cx('status status--alerta')}" style="white-space:normal">Aguardando endereço e celular</span>`,
    )
    expect(html).toContain('Cadastre o endereço e o celular no seu Perfil.')
    expect(html).toMatch(perfilLink)
    expect(html).not.toContain('Confirmar entrega')
    expect(html).not.toContain('Acompanhar entrega')
    expect(html).not.toMatch(/<button[^>]*>[^<]*[Cc]onfirm/)
  })

  test('devolvido pelo auditor: "Correção pedida", o texto do auditor e "Corrigir no Perfil" (sem pedir o que já tem)', () => {
    const html = grade([faixa(45, { status: 'disponivel', correcao: 'O CEP não bate com a cidade.' })])
    expect(html).toContain(
      `<span class="${cx('status status--alerta')}" style="white-space:normal">Correção pedida</span>`,
    )
    expect(html).toContain('Precisamos de uma correção:</b> O CEP não bate com a cidade.')
    expect(html).toContain(
      'Corrija no Perfil (Alterar endereço ou Editar meus dados) e salve: o brinde volta sozinho para a conferência.',
    )
    expect(html).toMatch(/<a class="[^"]*" href="\/app\/perfil">Corrigir no Perfil<\/a>/)
    expect(html).not.toContain('Aguardando endereço e celular')
    expect(html).not.toContain('Cadastre o endereço e o celular')
    // Texto vazio não é pedido de correção: fica o aguardando.
    const vazio = grade([faixa(45, { status: 'disponivel', correcao: '  ' })])
    expect(vazio).toContain('Aguardando endereço e celular')
    expect(vazio).not.toContain('Correção pedida')
  })

  test('o andamento: em conferência, separada, enviada, entregue e não entregue (sem reenvio)', () => {
    const html = grade([
      faixa(30, { status: 'solicitado' }),
      faixa(45, { status: 'aprovado' }),
      faixa(60, { status: 'separado' }),
      faixa(75, { status: 'enviado' }),
      faixa(90, { status: 'entregue' }),
      faixa(120, { status: 'nao_entregue' }),
    ])
    expect(html.match(/>Em conferência</g)).toHaveLength(2)
    for (const selo of ['Separada', 'Enviada', 'Entregue']) expect(html).toContain(`>${selo}</span>`)
    expect(html).toContain(`<span class="${cx('status status--erro')}" style="white-space:normal">Não entregue</span>`)
    expect(html).toContain('Esgotadas as 3 tentativas de entrega, o brinde não é reenviado (regulamento 9.11).')
    expect(html.match(/Acompanhar entrega/g)).toHaveLength(6)
    expect(html).not.toContain('Completar o perfil')
    expect(html).not.toContain('Endereço confirmado')
    expect(html).not.toContain('Confirmar entrega')
  })
})
