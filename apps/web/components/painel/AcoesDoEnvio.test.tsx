import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { saidaLogisticaEnvio, saidaLogisticaEnvios, saidaLogisticaVer } from '@baly/core/resgate'

/**
 * S-22 (P-346): um envio só por pessoa em Entregas, renderizado como o servidor manda ao navegador, com as leituras e
 * as Server Actions dubladas. A lista com uma linha por envio; no detalhe, o quadro "Neste envio" com o passo para
 * todos (separar com o modelo de cada ioiô, enviar com um código e um link, entregue), e as Ações do brinde sem o
 * passo de um brinde só. Dados sintéticos.
 */
const leituras = vi.hoisted(() => ({ lista: vi.fn(), resgate: vi.fn(), envio: vi.fn(), eu: vi.fn() }))
vi.mock('@/lib/dados/equipe', () => ({
  lerLogistica: leituras.lista,
  lerResgate: leituras.resgate,
  lerEnvio: leituras.envio,
  lerEu: leituras.eu,
}))
vi.mock('@/lib/acoes/logistica', () => ({
  avancar: vi.fn(),
  avancarEnvio: vi.fn(),
  cancelar: vi.fn(),
  corrigirRastreio: vi.fn(),
  naoEntregue: vi.fn(),
  reenviar: vi.fn(),
  baixarPlanilha: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { marcadosDoEnvio, passoDoEnvio, rotuloDoPasso } = await import('./AcoesDoEnvio.tsx')
const { default: Entregas } = await import('../../app/admin/(painel)/resgates/page.tsx')
const { default: DetalheDaEntrega } = await import('../../app/admin/(painel)/resgates/[id]/page.tsx')

const brinde = (id: number, status: string, porModelo: boolean, pontos: number) => ({
  id,
  protocolo: `BALY-2026-0000${String(id)}`,
  status,
  pontos,
  entrega: 'casa',
  premio: { nome: 'x', modelo: porModelo ? '01 ioiô BALY' : '01 fardo de Baly' },
  por_modelo: porModelo,
  modelo_escolhido: null,
  rastreio: status === 'enviado' ? 'AB123456789BR' : null,
  rastreio_url: status === 'enviado' ? 'https://rastreamento.correios.com.br/app/index.php' : null,
  confirmado_em: '2026-11-24T18:53:00.000Z',
  prazo_postagem_ate: '2026-12-24T18:53:00.000Z',
  atrasado: false,
})

const RESGATE = {
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'aprovado',
  pontos: 30,
  premio: { nome: '01 ioiô BALY', modelo: 'Ioiô Baly' },
  destinatario: 'Ana Sintética',
  cpf: '529.982.247-25',
  endereco: null,
  celular: null,
  enderecos_outras_contas: 0,
  outros_brindes: [
    { id: 57, protocolo: 'BALY-2026-000057', modelo: '01 ioiô BALY', status: 'aprovado', prazo_postagem_ate: null },
    { id: 63, protocolo: 'BALY-2026-000063', modelo: '01 fardo de Baly', status: 'aprovado', prazo_postagem_ate: null },
    { id: 99, protocolo: 'BALY-2026-000099', modelo: '01 fardo de Baly', status: 'enviado', prazo_postagem_ate: null },
  ],
  eventos: [{ status: 'disponivel', em: '2026-11-24T18:00:00.000Z', por: null }],
  rastreio: null,
  rastreio_url: null,
  origem: 'faixa',
  confirmado_em: '2026-11-24T18:53:00.000Z',
  prazo_postagem_ate: '2026-12-24T18:53:00.000Z',
  atrasado: false,
  por_modelo: true,
  modelo_escolhido: null,
  modelos_disponiveis: [{ id: 3, nome: 'Azul', disponivel: 4 }],
  cupons_aprovados: { itens: [], proximo_cursor: null },
}

async function detalhe(
  brindes: ReturnType<typeof brinde>[],
  modelos = [{ id: 3, nome: 'Azul', disponivel: 4 }],
  falhaDoEnvio = false,
): Promise<string> {
  leituras.resgate.mockResolvedValueOnce({ ok: true, dados: saidaLogisticaVer.parse(RESGATE) })
  leituras.envio.mockResolvedValueOnce(
    falhaDoEnvio
      ? { ok: false, erro: 'tente_novamente', mensagem: 'Tente novamente em instantes.' }
      : { ok: true, dados: saidaLogisticaEnvio.parse({ id: 41, brindes, modelos_disponiveis: modelos }) },
  )
  return renderToStaticMarkup(
    (await DetalheDaEntrega({
      params: Promise.resolve({ id: '41' }),
      searchParams: Promise.resolve({}),
    })) as ReactElement,
  )
}

beforeEach(() => {
  for (const f of Object.values(leituras)) f.mockReset()
})

describe('o passo do envio', () => {
  const b = (id: number, status: string, porModelo = false) => ({
    id,
    protocolo: 'x',
    status: status as 'aprovado',
    por_modelo: porModelo,
    entrega: 'casa' as const,
    rotulo: 'x',
  })
  test('separa os aprovados; com todos separados, envia; com todos enviados, entregue; misturado, nada', () => {
    expect(passoDoEnvio([b(1, 'aprovado'), b(2, 'separado')], true)).toEqual({ para: 'separado', ids: [1], ficam: 0 })
    expect(passoDoEnvio([b(1, 'separado'), b(2, 'separado')], true)).toEqual({ para: 'enviado', ids: [1, 2], ficam: 0 })
    expect(passoDoEnvio([b(1, 'enviado'), b(2, 'enviado')], true)).toEqual({ para: 'entregue', ids: [1, 2], ficam: 0 })
    expect(passoDoEnvio([b(1, 'enviado'), b(2, 'entregue')], true)).toBeNull()
  })

  test('revisão de 26/11: sem estoque de ioiô, os outros separam e saem; o ioiô fica para outro envio', () => {
    expect(passoDoEnvio([b(1, 'aprovado', true), b(2, 'aprovado')], false)).toEqual({
      para: 'separado',
      ids: [2],
      ficam: 1,
    })
    expect(passoDoEnvio([b(1, 'aprovado', true), b(2, 'separado')], false)).toEqual({
      para: 'enviado',
      ids: [2],
      ficam: 1,
    })
    // Com estoque, o ioiô entra na separação (o envio espera por ele).
    expect(passoDoEnvio([b(1, 'aprovado', true), b(2, 'separado')], true)).toEqual({
      para: 'separado',
      ids: [1],
      ficam: 0,
    })
    // Só ioiôs, sem estoque: nada a fazer pelo envio.
    expect(passoDoEnvio([b(1, 'aprovado', true), b(2, 'aprovado', true)], false)).toBeNull()
  })

  test('S-31: só os marcados andam; os outros ficam para outro envio', () => {
    const grupo = [b(1, 'aprovado'), b(2, 'aprovado'), b(3, 'aprovado')]
    expect(passoDoEnvio(marcadosDoEnvio(grupo, new Set([3])), true)).toEqual({
      para: 'separado',
      ids: [1, 2],
      ficam: 0,
    })
    // Separados os marcados, o envio sai só com eles, sem esperar o aprovado desmarcado.
    const depois = [b(1, 'separado'), b(2, 'separado'), b(3, 'aprovado')]
    expect(passoDoEnvio(marcadosDoEnvio(depois, new Set([3])), true)).toEqual({
      para: 'enviado',
      ids: [1, 2],
      ficam: 0,
    })
    expect(passoDoEnvio(marcadosDoEnvio(depois, new Set()), true)).toEqual({ para: 'separado', ids: [3], ficam: 0 })
    // Nenhum marcado: nenhum passo.
    expect(passoDoEnvio(marcadosDoEnvio(grupo, new Set([1, 2, 3])), true)).toBeNull()
  })

  test('S-31: o pacote enviado é um só: a entrega vale para todos, sem escolha', () => {
    const enviados = [b(1, 'enviado'), b(2, 'enviado')]
    expect(marcadosDoEnvio(enviados, new Set([2]))).toEqual(enviados)
  })

  test('S-31: o botão diz quantos vão', () => {
    const passo = (para: 'separado' | 'enviado' | 'entregue', n: number) => ({
      para,
      ids: Array.from({ length: n }, (_, i) => i + 1),
      ficam: 0,
    })
    expect(rotuloDoPasso(passo('separado', 8), 8, 8)).toBe('Marcar os 8 como separados')
    expect(rotuloDoPasso(passo('separado', 1), 8, 8)).toBe('Marcar o que falta como separado')
    expect(rotuloDoPasso(passo('separado', 3), 3, 8)).toBe('Marcar 3 de 8 como separados')
    expect(rotuloDoPasso(passo('separado', 1), 1, 8)).toBe('Marcar 1 de 8 como separado')
    expect(rotuloDoPasso(passo('enviado', 8), 8, 8)).toBe('Marcar os 8 como enviados')
    expect(rotuloDoPasso(passo('enviado', 3), 3, 8)).toBe('Marcar 3 de 8 como enviados')
    expect(rotuloDoPasso(passo('enviado', 1), 1, 8)).toBe('Marcar 1 de 8 como enviado')
    expect(rotuloDoPasso(passo('entregue', 3), 3, 3)).toBe('Marcar os 3 como entregues')
  })
})

describe('S-22: Entregas por envio', () => {
  test('a lista: uma linha por envio, com os protocolos, as recompensas e o selo', async () => {
    leituras.eu.mockResolvedValueOnce({ ok: true, dados: { papeis: ['logistica'] } })
    leituras.lista.mockResolvedValueOnce({
      ok: true,
      dados: saidaLogisticaEnvios.parse({
        itens: [
          {
            id: 41,
            participante: 'Ana S.',
            status: 'aprovado',
            rastreio: null,
            brindes: [
              { id: 41, protocolo: 'BALY-2026-000041', modelo: '01 ioiô BALY', pontos: 30 },
              { id: 63, protocolo: 'BALY-2026-000063', modelo: '01 fardo de Baly', pontos: 45 },
            ],
            em: '2026-11-24T18:00:00.000Z',
            origem: 'faixa',
            confirmado_em: '2026-11-24T18:53:00.000Z',
            prazo_postagem_ate: '2026-12-24T18:53:00.000Z',
            atrasado: false,
            abertos_da_pessoa: 2,
          },
        ],
        proximo_cursor: null,
      }),
    })
    const html = renderToStaticMarkup((await Entregas({ searchParams: Promise.resolve({}) })) as ReactElement)
    expect(html.match(/<tr>/g)).toHaveLength(2)
    expect(html).toContain('BALY-2026-000041<')
    expect(html).toContain('BALY-2026-000063<')
    expect(html).toContain('2 brindes')
    expect(html).toContain('href="/admin/resgates/41"')
  })

  test('no detalhe, três aprovados: "Neste envio", um modelo por ioiô e "Marcar os 3 como separados"', async () => {
    const html = await detalhe([
      brinde(41, 'aprovado', true, 30),
      brinde(57, 'aprovado', true, 45),
      brinde(63, 'aprovado', false, 75),
    ])
    expect(html).toContain('Neste envio')
    expect(html).toContain('3 brindes')
    expect(html).toContain('name="modelo-41"')
    expect(html).toContain('name="modelo-57"')
    expect(html).not.toContain('name="modelo-63"')
    expect(html).toContain('Marcar os 3 como separados')
    // S-31: uma caixa por brinde, todas marcadas.
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(3)
    expect(html).toContain('Desmarque o que não vai nesta caixa')
    // As Ações do brinde sem o passo de um brinde só (cancelar fica).
    expect(html).not.toContain('Marcar como separada')
    expect(html).toContain('use os botões de &quot;Neste envio&quot;')
    expect(html).toContain('Cancelar entrega')
    // Os outros brindes da pessoa sem os do envio.
    expect(html).toContain('BALY-2026-000099')
  })

  test('todos separados: um código e um link para os três', async () => {
    const html = await detalhe([
      brinde(41, 'separado', true, 30),
      brinde(57, 'separado', true, 45),
      brinde(63, 'separado', false, 75),
    ])
    expect(html).toContain('Código de rastreio (um só para o envio)')
    expect(html).toContain('name="rastreio_url"')
    expect(html).toContain('Marcar os 3 como enviados')
  })

  test('um separado esperando dois aprovados: separa os que faltam', async () => {
    const html = await detalhe([
      brinde(41, 'aprovado', true, 30),
      brinde(57, 'aprovado', false, 45),
      brinde(63, 'separado', false, 75),
    ])
    expect(html).toContain('Marcar os 2 como separados')
    expect(html).toContain('o envio sai quando todos os marcados estiverem separados')
    expect(html).toContain('Para enviar só os já separados, desmarque os outros.')
  })

  test('S-31: enviados num pacote só: sem caixas, e a entrega vale para todos', async () => {
    const html = await detalhe([brinde(41, 'enviado', true, 30), brinde(63, 'enviado', false, 75)])
    expect(html).not.toContain('type="checkbox"')
    expect(html).not.toContain('Desmarque o que não vai nesta caixa')
    expect(html).toContain('Marcar os 2 como entregues')
  })

  test('revisão de 26/11: sem estoque de ioiô, os outros separam e o ioiô fica para outro envio', async () => {
    const html = await detalhe([brinde(41, 'aprovado', true, 30), brinde(63, 'aprovado', false, 75)], [])
    expect(html).toContain('o ioiô fica para')
    expect(html).not.toContain('name="modelo-41"')
    expect(html).toContain('Marcar o que falta como separado')
  })

  test('revisão de 26/11: menos unidades que ioiôs, cada ioiô pode ficar para outro envio', async () => {
    const html = await detalhe(
      [brinde(41, 'aprovado', true, 30), brinde(57, 'aprovado', true, 60)],
      [{ id: 3, nome: 'Azul', disponivel: 1 }],
    )
    expect(html).toContain('Deixar para outro envio (sem unidade)')
  })

  test('revisão de 26/11: o envio não abre: o aviso, e nenhum passo de um brinde só', async () => {
    const html = await detalhe([], undefined, true)
    expect(html).toContain('Tente novamente em instantes.')
    expect(html).not.toContain('Marcar como separada')
    expect(html).toContain('Cancelar entrega')
  })

  test('um brinde só no envio: as Ações de sempre, sem o quadro', async () => {
    const html = await detalhe([brinde(41, 'aprovado', true, 30)])
    expect(html).not.toContain('Neste envio')
    expect(html).toContain('Marcar como separada')
  })
})
