import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { fimDoDiaEmSaoPaulo, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'

/**
 * O bloco "Seus dados (LGPD)" do regulamento (S-10), renderizado como o servidor manda ao navegador, com as Server
 * Actions e o Turnstile dublados: a situação de cada pedido (com o prazo no dia certo), o botão "Baixar" só quando o
 * núcleo diz `pode_baixar`, o texto do motivo da resposta e a caixa da senha com o Turnstile da ação `lgpd_baixar`.
 */
vi.mock('@/lib/acoes/perfil', () => ({
  pedidosLgpdAcao: vi.fn(() => new Promise(() => undefined)),
  pedirLgpdAcao: vi.fn(),
  baixarLgpdAcao: vi.fn(),
}))
vi.mock('@/components/seguranca/Turnstile', () => ({
  Turnstile: ({ acao }: { readonly acao: string }) => <div data-turnstile={acao} />,
}))

const { BaixarDadosLgpd, PedidosLgpdDoSite, TabelaDosPedidosLgpd } = await import('./PedidosLgpdDoSite.tsx')

const PRAZO = fimDoDiaEmSaoPaulo('2026-11-27')

const pedido = (extra: Partial<Parameters<typeof TabelaDosPedidosLgpd>[0]['pedidos'][number]>) => ({
  protocolo: 'LGPD-000001',
  tipo: 'acesso' as const,
  status: 'pendente' as const,
  prazo_ate: PRAZO,
  disponivel_ate: null,
  pode_baixar: false,
  resposta: null,
  ...extra,
})

describe('tabela dos pedidos do titular', () => {
  test('pendente: em atendimento até o dia do prazo (sem cair no dia anterior)', () => {
    const html = renderToStaticMarkup(<TabelaDosPedidosLgpd pedidos={[pedido({})]} aoBaixar={vi.fn()} aberto={null} />)
    expect(html).toContain('Em atendimento (até 27/11)')
    expect(html).not.toContain('26/11')
    expect(html).not.toContain('<button')
  })

  test('acesso pronto: "Pronto até" e o botão "Baixar"; vencido: atendido, sem botão', () => {
    const html = renderToStaticMarkup(
      <TabelaDosPedidosLgpd
        pedidos={[
          pedido({ status: 'executado', disponivel_ate: '2026-11-20T15:00:00.000Z', pode_baixar: true }),
          pedido({ protocolo: 'LGPD-000002', status: 'executado', disponivel_ate: '2026-11-01T15:00:00.000Z' }),
        ]}
        aoBaixar={vi.fn()}
        aberto={null}
      />,
    )
    expect(html).toContain('Pronto até 20/11')
    expect(html.match(/<button[^>]*>Baixar<\/button>/g)).toHaveLength(1)
    // O botão diz de que pedido é: ao cancelar a caixa, o foco volta a ele (e não cai no body).
    expect(html).toMatch(/<button[^>]*data-baixar="LGPD-000001"[^>]*>Baixar<\/button>/)
    expect(html).toContain('Atendido (prazo para baixar encerrado)')
  })

  test('exclusão atendida e respondida (com o texto do motivo logo abaixo)', () => {
    const html = renderToStaticMarkup(
      <TabelaDosPedidosLgpd
        pedidos={[
          pedido({ tipo: 'exclusao', status: 'executado' }),
          pedido({
            protocolo: 'LGPD-000002',
            tipo: 'exclusao',
            status: 'respondido',
            resposta: TEXTOS_DOS_MOTIVOS_LGPD.obrigacao_legal,
          }),
        ]}
        aoBaixar={vi.fn()}
        aberto={null}
      />,
    )
    expect(html).toContain('>Atendido<')
    expect(html).toContain('Respondido')
    expect(html).toContain(TEXTOS_DOS_MOTIVOS_LGPD.obrigacao_legal)
    expect(html).toContain('Exclusão')
  })

  test('com a caixa aberta, o botão do mesmo pedido fica desligado', () => {
    const html = renderToStaticMarkup(
      <TabelaDosPedidosLgpd
        pedidos={[pedido({ status: 'executado', disponivel_ate: '2026-11-20T15:00:00.000Z', pode_baixar: true })]}
        aoBaixar={vi.fn()}
        aberto="LGPD-000001"
      />,
    )
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Baixar<\/button>/)
  })
})

describe('caixa "Baixar": senha e Turnstile no próprio bloco', () => {
  test('o texto com o protocolo, a senha atual, o Turnstile da ação lgpd_baixar e o botão (desligado até o robô)', () => {
    const html = renderToStaticMarkup(
      <BaixarDadosLgpd
        protocolo="LGPD-000001"
        aoCancelar={vi.fn()}
        aoConcluir={vi.fn()}
        aoRecusar={vi.fn()}
        aoSemSessao={vi.fn()}
      />,
    )
    expect(html).toContain('protocolo LGPD-000001')
    expect(html).toContain('Confirme sua senha')
    expect(html).toMatch(/<input[^>]*type="password"[^>]*autocomplete="current-password"/i)
    expect(html).toMatch(/<input[^>]*name="senha"/)
    expect(html).toContain('data-turnstile="lgpd_baixar"')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Baixar arquivo<\/button>/)
    expect(html).toContain('Cancelar')
  })
})

describe('o bloco', () => {
  test('carregando: os textos do colega continuam; nada é lido no servidor', () => {
    const html = renderToStaticMarkup(<PedidosLgpdDoSite />)
    expect(html).toContain('Carregando…')
  })
})
