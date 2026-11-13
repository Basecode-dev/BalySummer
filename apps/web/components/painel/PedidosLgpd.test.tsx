import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { saidaLgpdListar, saidaLgpdVer } from '@baly/core/admin'
import type { SaidaLgpdListar } from '@baly/core/admin'
import { fimDoDiaEmSaoPaulo, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import { px } from './colega.ts'

/**
 * Atendimento LGPD no painel (S-10), renderizado como o servidor manda ao navegador, com as leituras e as ações
 * dubladas (nada é chamado de verdade): a lista com os totais, o prazo e o link do protocolo; o pedido com os botões
 * que o `acoes` do núcleo manda, o que trava a exclusão (por protocolos), a confirmação pelo protocolo e o resultado.
 */
const leituras = vi.hoisted(() => ({ lista: vi.fn(), pedido: vi.fn() }))
const MOTIVOS = [
  { codigo: 'analise_de_fraude', texto: 'Texto da análise de fraude.' },
  { codigo: 'obrigacao_legal', texto: 'Texto da obrigação legal.' },
] as const
vi.mock('@/lib/dados/equipe', () => ({
  lerPedidosLgpd: leituras.lista,
  lerPedidoLgpd: leituras.pedido,
  motivosDaRespostaLgpd: () => MOTIVOS,
}))
vi.mock('@/lib/acoes/lgpd', () => ({ liberarLgpd: vi.fn(), excluirLgpd: vi.fn(), responderLgpd: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: (rota: string) => {
    throw new Error(`redirect ${rota}`)
  },
}))

const { default: Lista } = await import('../../app/admin/(painel)/lgpd/page.tsx')
const { default: Detalhe } = await import('../../app/admin/(painel)/lgpd/[protocolo]/page.tsx')
const { AcoesDoPedidoLgpd, ConfirmacaoDaExclusao, FormDaResposta } = await import('./AcoesDoPedidoLgpd.tsx')

const PRAZO = fimDoDiaEmSaoPaulo('2026-11-27')

const pedidoDaLista = (extra: Partial<SaidaLgpdListar['itens'][number]>) => ({
  protocolo: 'LGPD-000123',
  tipo: 'acesso',
  status: 'pendente',
  em: '2026-11-12T13:00:00.000Z',
  prazo_ate: PRAZO,
  prazo_situacao: 'em_dia',
  executado_em: null,
  disponivel_ate: null,
  baixado_em: null,
  resposta_motivo: null,
  a_concluir: false,
  ...extra,
})

async function lista(dados: unknown): Promise<string> {
  leituras.lista.mockResolvedValueOnce({ ok: true, dados: saidaLgpdListar.parse(dados) })
  return renderToStaticMarkup((await Lista({ searchParams: Promise.resolve({}) })) as ReactElement)
}

const BASE_DO_PEDIDO = {
  protocolo: 'LGPD-000123',
  tipo: 'acesso',
  status: 'pendente',
  em: '2026-11-12T13:00:00.000Z',
  prazo_ate: PRAZO,
  prazo_situacao: 'em_dia',
  executado_em: null,
  disponivel_ate: null,
  baixado_em: null,
  resposta_motivo: null,
  executado_por_nome: null,
  login_encerrado_em: null,
  conta: 'ativa',
  acesso_pendente: null,
  cupons_na_fila: [],
  cupons_na_fila_total: 0,
  brindes_a_caminho: [],
  brindes_a_cancelar: [],
  brindes_entregues: 0,
  travas: [],
  acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: false },
} as const

/** Com trava, o núcleo manda as travas e tira o excluir das ações (responder continua). */
const SO_RESPONDER = { liberar: false, excluir: false, concluir_exclusao: false, responder: true } as const

const EXCLUSAO_PENDENTE = {
  ...BASE_DO_PEDIDO,
  protocolo: 'LGPD-000124',
  tipo: 'exclusao',
  acoes: { liberar: false, excluir: true, concluir_exclusao: false, responder: true },
} as const

async function detalhe(dados: unknown, protocolo = 'LGPD-000123'): Promise<string> {
  leituras.pedido.mockResolvedValueOnce({ ok: true, dados: saidaLgpdVer.parse(dados) })
  return renderToStaticMarkup((await Detalhe({ params: Promise.resolve({ protocolo }) })) as ReactElement)
}

beforeEach(() => {
  leituras.lista.mockReset()
  leituras.pedido.mockReset()
})

describe('lista dos pedidos (W1)', () => {
  test('no topo, os totais de todos os pendentes: vencido em vermelho, vencendo em alerta', async () => {
    const html = await lista({
      itens: [],
      proximo_cursor: null,
      pendentes: 6,
      vencendo: 2,
      vencidos: 1,
      a_concluir: 0,
    })
    expect(html).toContain(`<span class="${px('status status--analise')}">6 pendentes</span>`)
    expect(html).toContain(`<span class="${px('status status--alerta')}">2 vencendo em até 3 dias</span>`)
    expect(html).toContain(`<span class="${px('status status--erro')}">1 vencido</span>`)
    expect(html).not.toContain('com o acesso a encerrar')
  })

  test('exclusão feita com o acesso ainda aberto: "Atendido · acesso não encerrado" em alerta e o total no topo', async () => {
    const html = await lista({
      itens: [
        pedidoDaLista({
          protocolo: 'LGPD-000121',
          tipo: 'exclusao',
          status: 'executado',
          prazo_situacao: null,
          a_concluir: true,
        }),
        pedidoDaLista({ protocolo: 'LGPD-000120', tipo: 'exclusao', status: 'executado', prazo_situacao: null }),
      ],
      proximo_cursor: null,
      pendentes: 0,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 1,
    })
    expect(html).toContain(`<span class="${px('status status--alerta')}">1 com o acesso a encerrar</span>`)
    expect(html).toContain(`<span class="${px('status status--alerta')}">Atendido · acesso não encerrado</span>`)
    // A outra exclusão, já concluída, continua "Atendido".
    expect(html).toContain(`<span class="${px('status status--ok')}">Atendido</span>`)
    expect(html).toContain('href="/admin/lgpd/LGPD-000121"')
  })

  test('protocolo leva ao pedido (sem prefetch: a leitura é registrada); situação e tipo de cada um', async () => {
    const html = await lista({
      itens: [
        pedidoDaLista({}),
        pedidoDaLista({
          protocolo: 'LGPD-000122',
          status: 'executado',
          prazo_situacao: null,
          disponivel_ate: '2026-11-20T15:00:00.000Z',
        }),
        pedidoDaLista({ protocolo: 'LGPD-000121', tipo: 'exclusao', status: 'executado', prazo_situacao: null }),
        pedidoDaLista({ protocolo: 'LGPD-000120', tipo: 'exclusao', status: 'respondido', prazo_situacao: null }),
      ],
      proximo_cursor: null,
      pendentes: 1,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 0,
    })
    expect(html).toContain('href="/admin/lgpd/LGPD-000123"')
    expect(html).toContain('href="/admin/lgpd/LGPD-000120"')
    expect(html).toContain('>Pendente<')
    expect(html).toContain('>Liberado até 20/11<')
    expect(html).toContain('>Atendido<')
    expect(html).toContain('>Respondido<')
    expect(html).toContain('>Exclusão<')
  })

  test('o prazo sai no dia certo (fim do dia em São Paulo) e só o pendente vencendo ou vencido fica em destaque', async () => {
    const html = await lista({
      itens: [
        pedidoDaLista({ prazo_situacao: 'vencido' }),
        pedidoDaLista({ protocolo: 'LGPD-000122', prazo_situacao: 'vencendo' }),
        pedidoDaLista({ protocolo: 'LGPD-000121', status: 'executado', prazo_situacao: null }),
      ],
      proximo_cursor: null,
      pendentes: 2,
      vencendo: 1,
      vencidos: 1,
      a_concluir: 0,
    })
    expect(html).toContain(`<span class="${px('status status--erro')}">27/11/2026 · vencido</span>`)
    expect(html).toContain(`<span class="${px('status status--alerta')}">27/11/2026 · vencendo</span>`)
    expect(html).toContain('<td>27/11/2026</td>')
    expect(html).not.toContain('26/11/2026')
  })

  test('o rodapé diz para abrir o pedido (o atendimento agora é no painel)', async () => {
    const html = await lista({
      itens: [],
      proximo_cursor: null,
      pendentes: 0,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 0,
    })
    expect(html).toContain('A lista não mostra dados pessoais. Abra o pedido para atender.')
    expect(html).not.toContain('administração técnica')
  })
})

describe('o pedido (S-10)', () => {
  test('protocolo fora do formato: 404, sem ler nada', async () => {
    await expect(Detalhe({ params: Promise.resolve({ protocolo: 'LGPD-1;drop' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(Detalhe({ params: Promise.resolve({ protocolo: 'C-000123' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(leituras.pedido).not.toHaveBeenCalled()
  })

  test('não encontrado: o texto do serviço e o caminho de volta', async () => {
    leituras.pedido.mockResolvedValueOnce({
      ok: false,
      erro: 'pedido_lgpd_nao_encontrado',
      mensagem: 'Pedido não encontrado.',
    })
    const html = renderToStaticMarkup(
      (await Detalhe({ params: Promise.resolve({ protocolo: 'LGPD-000999' }) })) as ReactElement,
    )
    expect(html).toContain('Pedido não encontrado.')
    expect(html).toContain('href="/admin/lgpd"')
  })

  test('acesso pendente: o cartão e só "Liberar a cópia"', async () => {
    const html = await detalhe({ ...BASE_DO_PEDIDO, acoes: { ...BASE_DO_PEDIDO.acoes, liberar: true } })
    expect(html).toContain('LGPD-000123')
    expect(html).toContain('Aberto em')
    expect(html).toContain('27/11/2026')
    expect(html).toContain('Liberar a cópia')
    expect(html).not.toContain('Excluir os dados')
    expect(html).not.toContain('Responder sem atender')
  })

  test('acesso liberado: até quando e se já foi baixado; nenhum botão', async () => {
    const liberado = {
      ...BASE_DO_PEDIDO,
      status: 'executado',
      prazo_situacao: null,
      executado_em: '2026-11-13T15:00:00.000Z',
      executado_por_nome: '[teste] Gestora Sintética',
      disponivel_ate: '2026-11-20T15:00:00.000Z',
    } as const
    const html = await detalhe(liberado)
    expect(html).toContain('Disponível até')
    expect(html).toContain('20/11')
    expect(html).toContain('Ainda não baixado')
    expect(html).toContain('por [teste] Gestora Sintética')
    expect(html).not.toContain('<button')
    expect(await detalhe({ ...liberado, baixado_em: '2026-11-14T12:00:00.000Z' })).toContain('Baixado em 14/11')
  })

  test('exclusão pendente sem trava: "Excluir os dados" e "Responder sem atender"', async () => {
    const html = await detalhe(EXCLUSAO_PENDENTE, 'LGPD-000124')
    expect(html).toContain('Excluir os dados')
    expect(html).toContain('Responder sem atender')
    expect(html).not.toContain('O que impede a exclusão')
  })

  test('conta sinalizada ou bloqueada: só responder, com o motivo', async () => {
    for (const conta of ['sinalizada', 'bloqueada'] as const) {
      const html = await detalhe(
        { ...EXCLUSAO_PENDENTE, conta, travas: [{ tipo: 'conta', conta }], acoes: SO_RESPONDER },
        'LGPD-000124',
      )
      expect(html).toContain('O que impede a exclusão')
      expect(html).toContain(conta === 'sinalizada' ? 'Conta sinalizada' : 'Conta bloqueada')
      expect(html).not.toContain('Excluir os dados')
      expect(html).toContain('Responder sem atender')
    }
  })

  test('as travas pelos protocolos: acesso pendente (com link), cupons na fila, brindes a caminho', async () => {
    const html = await detalhe(
      {
        ...EXCLUSAO_PENDENTE,
        acesso_pendente: 'LGPD-000041',
        cupons_na_fila: ['C-000101', 'C-000102'],
        cupons_na_fila_total: 5,
        brindes_a_caminho: ['R-000009'],
        travas: [
          { tipo: 'acesso_pendente', protocolo: 'LGPD-000041' },
          { tipo: 'cupons_na_fila', protocolos: ['C-000101', 'C-000102'], mais: 3 },
          { tipo: 'brindes_a_caminho', protocolos: ['R-000009'] },
        ],
        acoes: SO_RESPONDER,
      },
      'LGPD-000124',
    )
    expect(html).toContain('href="/admin/lgpd/LGPD-000041"')
    // O acesso que trava pode estar pendente ou já liberado e ainda não baixado (como o banco confere).
    expect(html).toContain('Este titular tem um pedido de acesso ainda não entregue:')
    expect(html).toContain('Libere a cópia e espere o download (ou o fim do prazo) antes de excluir.')
    expect(html).not.toContain('Libere a cópia antes de excluir.')
    expect(html).toContain('C-000101')
    expect(html).toContain('C-000102')
    expect(html).toContain('e mais 3')
    expect(html).toContain('Decida os cupons na Moderação antes.')
    expect(html).toContain('R-000009')
    expect(html).toContain('Aguarde a entrega.')
    expect(html).not.toContain('Excluir os dados')
    expect(html).toContain('Responder sem atender')
  })

  test('as travas e o botão de excluir são os que o núcleo manda (a tela não recalcula pelos campos)', async () => {
    // Campos com cupom na fila, mas o núcleo diz que nada trava: a tela segue o núcleo.
    const semTrava = await detalhe(
      { ...EXCLUSAO_PENDENTE, cupons_na_fila: ['C-000101'], cupons_na_fila_total: 1 },
      'LGPD-000124',
    )
    expect(semTrava).not.toContain('O que impede a exclusão')
    expect(semTrava).toContain('Excluir os dados')
    // Campos limpos, mas o núcleo manda uma trava e tira o excluir: a trava aparece e o botão não.
    const travado = await detalhe(
      {
        ...EXCLUSAO_PENDENTE,
        travas: [{ tipo: 'brindes_a_caminho', protocolos: ['R-000010'] }],
        acoes: SO_RESPONDER,
      },
      'LGPD-000124',
    )
    expect(travado).toContain('O que impede a exclusão')
    expect(travado).toContain('R-000010')
    expect(travado).not.toContain('Excluir os dados')
  })

  test('exclusão feita sem o login encerrado: o aviso e "Encerrar o acesso"', async () => {
    const html = await detalhe(
      {
        ...EXCLUSAO_PENDENTE,
        status: 'executado',
        prazo_situacao: null,
        conta: 'excluida',
        executado_em: '2026-11-13T15:00:00.000Z',
        acoes: { liberar: false, excluir: false, concluir_exclusao: true, responder: false },
      },
      'LGPD-000124',
    )
    expect(html).toContain('Os dados foram excluídos, mas o acesso da conta ainda não foi encerrado.')
    expect(html).toContain('Encerrar o acesso')
    expect(html).toContain('Ainda não encerrado')
    expect(html).not.toContain('Responder sem atender')
    // A situação do pedido diz o mesmo que a lista, em alerta (não "Atendido").
    expect(html).toContain(`<span class="${px('status status--alerta')}">Atendido · acesso não encerrado</span>`)
    expect(html).not.toContain('>Atendido<')
  })

  test('respondido: o texto do motivo, como o titular lê', async () => {
    const html = await detalhe(
      {
        ...EXCLUSAO_PENDENTE,
        status: 'respondido',
        prazo_situacao: null,
        resposta_motivo: 'analise_de_fraude',
        executado_em: '2026-11-13T15:00:00.000Z',
        acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: false },
      },
      'LGPD-000124',
    )
    expect(html).toContain('Respondido em')
    expect(html).toContain('Análise de fraude')
    expect(html).toContain('Texto da análise de fraude.')
    expect(html).not.toContain('<button')
  })
})

describe('ações do pedido (botões pelo acoes do núcleo)', () => {
  const props = {
    protocolo: 'LGPD-000124',
    acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: false },
    brindesACancelar: [],
    brindesEntregues: 0,
    motivos: MOTIVOS,
  } satisfies Parameters<typeof AcoesDoPedidoLgpd>[0]

  test('sem nenhuma ação: nada na tela', () => {
    expect(renderToStaticMarkup(<AcoesDoPedidoLgpd {...props} />)).toBe('')
  })

  test('cada ação, o seu botão', () => {
    const tudo = renderToStaticMarkup(
      <AcoesDoPedidoLgpd
        {...props}
        acoes={{ liberar: true, excluir: true, concluir_exclusao: true, responder: true }}
      />,
    )
    for (const rotulo of ['Liberar a cópia', 'Excluir os dados', 'Encerrar o acesso', 'Responder sem atender']) {
      expect(tudo).toContain(rotulo)
    }
    // Com trava, o núcleo tira o excluir das ações: o botão não aparece, responder continua.
    const travado = renderToStaticMarkup(<AcoesDoPedidoLgpd {...props} acoes={SO_RESPONDER} />)
    expect(travado).not.toContain('Excluir os dados')
    expect(travado).toContain('Responder sem atender')
  })

  test('a confirmação da exclusão: o que é cancelado, o que fica, o efeito, e o botão só com o protocolo', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDaExclusao
        protocolo="LGPD-000124"
        brindesACancelar={[
          { protocolo: 'R-000011', status: 'disponivel' },
          { protocolo: 'R-000012', status: 'separado' },
        ]}
        brindesEntregues={2}
        enviando={false}
        falha={null}
        aoConfirmar={vi.fn()}
      />,
    )
    expect(html).toContain('Brindes que serão cancelados:')
    expect(html).toContain('R-000011')
    expect(html).toContain('R-000012')
    expect(html).toContain('2 brindes entregues ficam só com o registro (brinde, datas e rastreio).')
    expect(html).toContain(
      'Nome, CPF, nascimento, celular, endereço e e-mail saem; a conta é encerrada e o login deixa de funcionar. Não tem volta.',
    )
    expect(html).toContain('Digite o protocolo para confirmar')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Excluir os dados<\/button>/)
  })

  test('sem brinde a cancelar nem entregue: só o efeito', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDaExclusao
        protocolo="LGPD-000124"
        brindesACancelar={[]}
        brindesEntregues={0}
        enviando={false}
        falha={null}
        aoConfirmar={vi.fn()}
      />,
    )
    expect(html).not.toContain('Brindes que serão cancelados')
    expect(html).not.toContain('entregue')
    expect(html).toContain('Não tem volta.')
  })

  test('a resposta sem atender: os motivos da lista fixa, com o texto que o titular lê (sem texto livre)', () => {
    const html = renderToStaticMarkup(
      <FormDaResposta motivos={MOTIVOS} enviando={false} falha={null} aoEnviar={vi.fn()} />,
    )
    expect(html.match(/type="radio"/g)).toHaveLength(2)
    expect(html).toContain('value="analise_de_fraude"')
    expect(html).toContain('value="obrigacao_legal"')
    expect(html).toContain('Análise de fraude')
    expect(html).toContain('Texto da obrigação legal.')
    expect(html).not.toContain('<textarea')
    // Sem motivo escolhido não há o que enviar (senão volta "Confira os campos destacados" sem nada destacado).
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Enviar resposta<\/button>/)
  })

  test('os textos do núcleo cobrem os dois motivos da tela', () => {
    expect(Object.keys(TEXTOS_DOS_MOTIVOS_LGPD).sort()).toEqual(MOTIVOS.map((m) => m.codigo).sort())
  })
})
