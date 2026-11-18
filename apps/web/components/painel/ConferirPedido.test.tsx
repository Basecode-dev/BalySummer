import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { saidaConferenciaVer } from '@baly/core/resgate'

/**
 * O pedido para o auditor conferir (auditoria_resgates), renderizado como o servidor manda ao navegador, com a leitura
 * e as ações dubladas. S-11 (revisão de 13/11): se o titular trocou o endereço ou o celular depois da liberação, a
 * tela mostra o sinal (a confirmação também exige ter aberto o pedido depois da troca, no banco). Dados sintéticos.
 */
const leituras = vi.hoisted(() => ({ pedido: vi.fn() }))
vi.mock('@/lib/dados/equipe', () => ({ lerPedido: leituras.pedido }))
vi.mock('@/lib/acoes/conferencia', () => ({
  cancelarPedido: vi.fn(),
  confirmarPedido: vi.fn(),
  devolverPedido: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { default: ConferirPedido } = await import('../../app/admin/(painel)/conferencia/[id]/page.tsx')

const PEDIDO = {
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'solicitado',
  pontos: 30,
  premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
  confirmado_em: '2026-11-12T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-12T12:00:00.000Z',
  atrasado: false,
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
  dados_atualizados_em: null,
  enderecos_outras_contas: 0,
  outros_brindes: [],
}

async function pagina(extra: Record<string, unknown>): Promise<string> {
  leituras.pedido.mockResolvedValueOnce({ ok: true, dados: saidaConferenciaVer.parse({ ...PEDIDO, ...extra }) })
  return renderToStaticMarkup((await ConferirPedido({ params: Promise.resolve({ id: '41' }) })) as ReactElement)
}

beforeEach(() => {
  leituras.pedido.mockReset()
})

describe('conferência: a troca do titular depois da liberação', () => {
  test('sem troca: nenhum sinal', async () => {
    expect(await pagina({})).not.toContain('alterou o endereço ou o celular')
  })

  test('com troca: o sinal, com o dia e a hora', async () => {
    const html = await pagina({ dados_atualizados_em: '2026-11-13T13:01:00.000Z' })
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
