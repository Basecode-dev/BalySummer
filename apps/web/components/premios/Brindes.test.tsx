import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cx } from '@/components/app/colega'
import type { BrindeNaLista } from './ListaDeBrindes.tsx'

/**
 * S-12 (regulamento vs3): o brinde na Cartela e no Histórico, renderizados como o servidor manda ao navegador, com as
 * leituras dubladas e dados sintéticos. Aguardando o endereço e o celular: o atalho "Completar o perfil". Devolvido pelo
 * auditor (aguardando, com o texto do que corrigir): "Correção pedida", o texto e "Corrigir no Perfil", sem pedir o
 * endereço e o celular que a pessoa pode já ter. No Histórico, o prazo é o da postagem (9.2).
 */
const leituras = vi.hoisted(() => ({ resumo: vi.fn(), cartela: vi.fn(), datas: vi.fn() }))
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }))
vi.mock('@/lib/dados/participante', () => ({
  lerResumo: leituras.resumo,
  lerCartela: leituras.cartela,
  lerDatasDaCampanha: leituras.datas,
}))

const { default: Inicio } = await import('../../app/app/page.tsx')
const { ListaDeBrindes } = await import('./ListaDeBrindes.tsx')

const CORRECAO = 'O número da casa está faltando.'

function faixa(pontos: number, brinde: { readonly status: string; readonly correcao?: string | null } | null) {
  return {
    id: pontos,
    nome: `Brinde de ${String(pontos)}`,
    faixa_pontos: pontos,
    descricao: null,
    imagem_url: null,
    atingida: true,
    brinde:
      brinde === null
        ? null
        : {
            protocolo: `BALY-2026-0000${String(pontos)}`,
            rotulo: 'x',
            prazo_postagem_ate: null,
            correcao: null,
            ...brinde,
          },
  }
}

async function cartela(faixas: ReturnType<typeof faixa>[]): Promise<string> {
  leituras.resumo.mockResolvedValueOnce({ ok: true, dados: { primeiro_nome: 'Ana' } })
  leituras.datas.mockResolvedValueOnce({ inicio: '05/11/2026', fim: '28/02/2027' })
  leituras.cartela.mockResolvedValueOnce({
    ok: true,
    dados: { acumulado: 90, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas, atividade: [] },
  })
  return renderToStaticMarkup((await Inicio()) as ReactElement)
}

const brinde = (extra: Partial<BrindeNaLista>): BrindeNaLista => ({
  id: 1,
  protocolo: 'BALY-2026-000001',
  premio: { nome: 'Ioiô Baly' },
  faixa_pontos: 30,
  em: '2026-11-10T12:00:00.000Z',
  status: 'disponivel',
  eventos: [],
  rastreio: null,
  prazo_postagem_ate: null,
  ...extra,
})

beforeEach(() => {
  leituras.resumo.mockReset()
  leituras.cartela.mockReset()
  leituras.datas.mockReset()
})

describe('Cartela: o cartão do brinde que espera o participante', () => {
  test('aguardando: cadastrar o endereço e o celular no Perfil ("Completar o perfil")', async () => {
    const html = await cartela([faixa(30, { status: 'disponivel' }), faixa(60, { status: 'solicitado' })])
    expect(html).toContain('Recompensa desbloqueada!')
    expect(html).toContain('Cadastre o endereço e o celular no seu Perfil para receber em casa, sem custo.')
    expect(html).toContain('href="/app/perfil">Completar o perfil</a>')
    expect(html).not.toContain('Confirmar entrega')
  })

  test('devolvido pelo auditor: vem antes do aguardando, com o texto e "Corrigir no Perfil"', async () => {
    const html = await cartela([
      faixa(30, { status: 'disponivel', correcao: CORRECAO }),
      faixa(60, { status: 'disponivel' }),
    ])
    expect(html).toContain('<b>Correção pedida</b>')
    expect(html).toContain(`Brinde de 30 · faixa de 30 pontos. <b>Precisamos de uma correção:</b> ${CORRECAO}`)
    expect(html).toContain(
      'Corrija no Perfil (Alterar endereço ou Editar meus dados) e salve: o brinde volta sozinho para a conferência.',
    )
    expect(html).toContain('href="/app/perfil">Corrigir no Perfil</a>')
    expect(html).not.toContain('Cadastre o endereço e o celular no seu Perfil')
  })

  test('nada esperando o participante: sem o cartão', async () => {
    const html = await cartela([faixa(30, { status: 'enviado' }), faixa(60, null)])
    expect(html).not.toContain('Recompensa desbloqueada!')
    expect(html).not.toContain('Correção pedida')
  })
})

describe('Histórico: aba Recompensas', () => {
  test('aguardando: "aguardando endereço e celular" e "Completar o perfil"', () => {
    const html = renderToStaticMarkup(<ListaDeBrindes brindes={[brinde({})]} />)
    expect(html).toMatch(/aguardando endereço\s+e celular/)
    expect(html).toContain('href="/app/perfil">Completar o perfil</a>')
  })

  test('devolvido: selo "Correção pedida", o texto do auditor, a dica e "Corrigir no Perfil"', () => {
    const html = renderToStaticMarkup(<ListaDeBrindes brindes={[brinde({ correcao: CORRECAO })]} />)
    expect(html).toContain(`<span class="${cx('status status--alerta')}">Correção pedida</span>`)
    expect(html).toContain(`<b>Precisamos de uma correção:</b> ${CORRECAO}`)
    expect(html).toContain('Corrija no Perfil (Alterar endereço ou Editar meus dados) e salve')
    expect(html).toContain('href="/app/perfil">Corrigir no Perfil</a>')
    expect(html).not.toContain('aguardando endereço')
  })

  test('o prazo é o da postagem (9.2), não o da entrega', () => {
    const html = renderToStaticMarkup(
      <ListaDeBrindes
        brindes={[brinde({ status: 'separado', prazo_postagem_ate: '2026-12-10T12:00:00.000Z', correcao: null })]}
      />,
    )
    expect(html).toContain('· postagem até 10/12/2026')
    expect(html).not.toContain('entrega até')
  })

  test('S-16: o link de rastreio abre em outra aba, com o domínio ao lado; sem link, só o código', () => {
    const link = 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789'
    const html = renderToStaticMarkup(
      <ListaDeBrindes brindes={[brinde({ status: 'enviado', rastreio: 'BR123456789', rastreio_url: link })]} />,
    )
    expect(html).toContain(
      `<a href="${link.replace('&', '&amp;')}" target="_blank" rel="noopener noreferrer">Acompanhar entrega</a>`,
    )
    expect(html).toContain('(rastreamento.correios.com.br)')
    const semLink = renderToStaticMarkup(
      <ListaDeBrindes brindes={[brinde({ status: 'enviado', rastreio: 'BR123456789' })]} />,
    )
    expect(semLink).toContain('BR123456789')
    expect(semLink).not.toContain('Acompanhar entrega')
  })

  test('não entregue: o desfecho na última etapa e o aviso de que não há reenvio (9.11)', () => {
    const html = renderToStaticMarkup(
      <ListaDeBrindes
        brindes={[
          brinde({
            status: 'nao_entregue',
            rastreio: 'BR123456789',
            eventos: [
              { status: 'solicitado', em: '2026-11-10T12:00:00.000Z' },
              { status: 'enviado', em: '2026-11-12T12:00:00.000Z' },
              { status: 'nao_entregue', em: '2026-11-20T12:00:00.000Z' },
            ],
          }),
        ]}
      />,
    )
    expect(html).toContain(`<span class="${cx('status status--erro')}">Não entregue</span>`)
    expect(html).toMatch(/<li data-feito="">Não entregue<small>20\/11<\/small><\/li>/)
    expect(html).toContain('Esgotadas as 3 tentativas de entrega, o brinde não é reenviado (regulamento 9.5).')
  })
})
