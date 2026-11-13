import { describe, expect, test } from 'vitest'
import { saidaConferenciaVer } from '@baly/core/resgate'
import { pedidoParaImprimir, textoDoPedido } from './conferencia.ts'

/**
 * `conferencia ver` legível: endereço, celular e e-mail mascarados (a tela do auditor é que os mostra inteiros). S-11
 * (revisão de 13/11): a troca do endereço ou do celular pelo titular depois da confirmação aparece em destaque (a
 * confirmação exige abrir o pedido de novo). Dados sintéticos.
 */
const PEDIDO = saidaConferenciaVer.parse({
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
})

describe('conferencia ver (texto)', () => {
  test('sem troca depois da confirmação: nenhum destaque; contato mascarado', () => {
    const texto = textoDoPedido(pedidoParaImprimir(PEDIDO))
    expect(texto).not.toContain('ATENÇÃO')
    expect(texto).not.toContain('90000-0001')
    expect(texto).not.toContain('ana@teste.local')
  })

  test('com troca: o destaque com a hora da última troca', () => {
    const texto = textoDoPedido(pedidoParaImprimir({ ...PEDIDO, dados_atualizados_em: '2026-11-13T13:01:00.000Z' }))
    expect(texto).toContain(
      'ATENÇÃO: o participante alterou o endereço ou o celular em 2026-11-13T13:01:00.000Z, depois da confirmação',
    )
  })
})
