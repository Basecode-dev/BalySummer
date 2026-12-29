import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { saidaConferenciaPessoas, saidaConferenciaVerPessoa } from '@baly/core/resgate'

/**
 * O pedido para o auditor conferir (auditoria_resgates), renderizado como o servidor manda ao navegador, com a leitura
 * e as ações dubladas. S-11 (revisão de 13/11): se o titular trocou o endereço ou o celular depois da liberação, a
 * tela mostra o sinal (a confirmação também exige ter aberto o pedido depois da troca, no banco). S-21 (P-346): a fila
 * com uma linha por pessoa e o pedido com o grupo (os brindes da pessoa no mesmo endereço). Dados sintéticos.
 */
const leituras = vi.hoisted(() => ({ pedido: vi.fn(), fila: vi.fn() }))
vi.mock('@/lib/dados/equipe', () => ({ lerPedido: leituras.pedido, lerConferencia: leituras.fila }))
vi.mock('@/lib/acoes/conferencia', () => ({
  cancelarPedido: vi.fn(),
  confirmarGrupo: vi.fn(),
  devolverGrupo: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { default: ConferirPedido } = await import('../../app/admin/(painel)/conferencia/[id]/page.tsx')
const { rotuloDaConfirmacao } = await import('./AcoesDaConferencia.tsx')
const { default: Conferencia } = await import('../../app/admin/(painel)/conferencia/page.tsx')

const BRINDE = {
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'solicitado',
  pontos: 30,
  premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
  confirmado_em: '2026-11-12T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-12T12:00:00.000Z',
  atrasado: false,
  dados_atualizados_em: null,
}

const PEDIDO = {
  id: 41,
  participante: {
    nome: 'Ana Sintética',
    cpf: '***.982.247-**',
    email: 'ana@teste.local',
    celular: '(11) 90000-0001',
    situacao: 'ativo',
    conta_dias: 12,
    acumulado: 45,
    cupons_aprovados: 6,
  },
  endereco: null,
  enderecos_outras_contas: 0,
  brindes: [BRINDE],
  outros_brindes: [],
}

async function pagina(extra: Record<string, unknown>, brinde: Record<string, unknown> = {}): Promise<string> {
  leituras.pedido.mockResolvedValueOnce({
    ok: true,
    dados: saidaConferenciaVerPessoa.parse({ ...PEDIDO, brindes: [{ ...BRINDE, ...brinde }], ...extra }),
  })
  return renderToStaticMarkup((await ConferirPedido({ params: Promise.resolve({ id: '41' }) })) as ReactElement)
}

beforeEach(() => {
  leituras.pedido.mockReset()
  leituras.fila.mockReset()
})

describe('conferência: a troca do titular depois da liberação', () => {
  test('sem troca: nenhum sinal', async () => {
    expect(await pagina({})).not.toContain('alterou o endereço ou o celular')
  })

  test('com troca: o sinal, com o dia e a hora', async () => {
    const html = await pagina({}, { dados_atualizados_em: '2026-11-13T13:01:00.000Z' })
    expect(html).toContain('O participante alterou o endereço ou o celular deste pedido em 13/11')
    expect(html).toContain('depois da liberação')
  })
})

describe('conferência no regulamento vs3 (S-12): sem confirmação do participante', () => {
  test('o pedido diz quando o brinde foi liberado (não "confirmado")', async () => {
    const html = await pagina({})
    expect(html).toContain('· liberado em 12/11')
    expect(html).not.toContain('confirmado em')
  })

  test('"Devolver": o participante corrige no Perfil e o brinde volta sozinho para a conferência', () => {
    // O texto fica na janela, que só monta o conteúdo aberta: confere-se no componente.
    const fonte = readFileSync(join(import.meta.dirname, 'AcoesDaConferencia.tsx'), 'utf8').replace(/\s+/g, ' ')
    expect(fonte).toContain(
      'O brinde volta para o participante, que corrige o endereço ou o celular no Perfil; ao salvar, o brinde volta ' +
        'sozinho para a conferência, e o prazo de 30 dias recomeça.',
    )
    expect(fonte).toContain('Corrija o endereço no Perfil.')
    expect(fonte).not.toMatch(/confirma(r|e)? de novo|nova confirmação/)
  })
})

describe('S-21: Auditar resgates por pessoa', () => {
  test('a fila: uma linha por pessoa, com os protocolos, as faixas e o selo "N brindes"', async () => {
    leituras.fila.mockResolvedValueOnce({
      ok: true,
      dados: saidaConferenciaPessoas.parse({
        itens: [
          {
            id: 41,
            participante: 'Ana S.',
            situacao: 'ativo',
            brindes: [
              { id: 41, protocolo: 'BALY-2026-000041', pontos: 30, premio: { nome: 'Ioiô', modelo: 'Ioiô Baly' } },
              { id: 57, protocolo: 'BALY-2026-000057', pontos: 45, premio: { nome: 'Fardo', modelo: 'Fardo Baly' } },
            ],
            confirmado_em: '2026-11-12T12:00:00.000Z',
            prazo_postagem_ate: '2026-12-12T12:00:00.000Z',
            atrasado: false,
            abertos_da_pessoa: 2,
          },
        ],
        proximo_cursor: null,
      }),
    })
    const html = renderToStaticMarkup((await Conferencia({ searchParams: Promise.resolve({}) })) as ReactElement)
    expect(html.match(/<tr>/g)).toHaveLength(2)
    expect(html).toContain('BALY-2026-000041<')
    expect(html).toContain('BALY-2026-000057<')
    expect(html).toContain('2 brindes')
    expect(html).toContain('Ioiô Baly (30)')
    expect(html).toContain('Fardo Baly (45)')
    expect(html).toContain('href="/admin/conferencia/41"')
  })

  test('o pedido com três brindes: cada um com a faixa, o título com a pessoa e as decisões para os três', async () => {
    const html = await pagina({
      brindes: [
        BRINDE,
        { ...BRINDE, id: 57, protocolo: 'BALY-2026-000057', pontos: 45 },
        {
          ...BRINDE,
          id: 63,
          protocolo: 'BALY-2026-000063',
          pontos: 200,
          dados_atualizados_em: '2026-11-14T13:01:00.000Z',
        },
      ],
    })
    expect(html).toContain('3 pedidos de Ana Sintética')
    for (const faixa of ['Faixa de 30 pontos', 'Faixa de 45 pontos', 'Faixa de 200 pontos'])
      expect(html).toContain(faixa)
    expect(html).toContain('Confirmar os 3 e enviar à logística')
    expect(html).toContain('Devolver os 3 para correção')
    // S-31: uma caixa por brinde, todas marcadas; o que ficar desmarcado continua em conferência.
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(3)
    expect(html).toContain('continua em conferência, com o próprio prazo')
    expect(html).toContain('Cancelar um pedido')
    expect(html).toContain('Os pontos do participante estão abaixo da faixa deste brinde.')
    expect(html).toContain('O participante alterou o endereço ou o celular destes pedidos em 14/11')
  })

  test('um brinde só: os textos de sempre', async () => {
    const html = await pagina({})
    expect(html).toContain('Confirmar e enviar à logística')
    expect(html).toContain('Devolver para correção')
    expect(html).not.toContain('Cancelar um pedido')
    expect(html).not.toContain('type="checkbox"')
  })

  test('S-31: o botão diz quantos vão para a logística', () => {
    expect(rotuloDaConfirmacao(1, 1)).toBe('Confirmar e enviar à logística')
    expect(rotuloDaConfirmacao(8, 8)).toBe('Confirmar os 8 e enviar à logística')
    expect(rotuloDaConfirmacao(3, 8)).toBe('Confirmar 3 de 8 e enviar à logística')
    expect(rotuloDaConfirmacao(1, 8)).toBe('Confirmar 1 de 8 e enviar à logística')
    expect(rotuloDaConfirmacao(0, 8)).toBe('Marque ao menos um pedido')
  })
})
