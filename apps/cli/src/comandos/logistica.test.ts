import { describe, expect, test } from 'vitest'
import type { SaidaLogisticaVer } from '@baly/core/resgate'
import { detalheParaImprimir } from './logistica.ts'

const DETALHE: SaidaLogisticaVer = {
  id: 1,
  protocolo: 'BALY-2026-000001',
  status: 'solicitado',
  pontos: 30,
  premio: { nome: 'Garrafa', modelo: 'Inox 500 ml' },
  destinatario: 'Persona Teste Sintetica',
  endereco: {
    cep: '01310100',
    logradouro: 'Avenida Paulista',
    numero: '1578',
    complemento: 'Apto 12',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    uf: 'SP',
    referencia: null,
  },
  enderecos_outras_contas: 0,
  celular: null,
  confirmado_em: null,
  outros_brindes: [],
  eventos: [],
  rastreio: null,
  origem: 'faixa',
  prazo_postagem_ate: '2026-12-04T12:00:00.000Z',
  atrasado: false,
  cupons_aprovados: { itens: [], proximo_cursor: null },
}

describe('logistica ver na CLI: o endereço completo nunca sai no terminal (nem no --json)', () => {
  test('número, complemento, metade do CEP e o logradouro ficam mascarados; cidade e UF ficam', () => {
    const impresso = JSON.stringify(detalheParaImprimir(DETALHE))
    for (const pedaco of ['1578', 'Apto 12', '01310100', '01310-100', 'Paulista'])
      expect(impresso).not.toContain(pedaco)
    expect(impresso).toContain('01310-***')
    expect(impresso).toContain('São Paulo')
    expect(impresso).toContain('"endereco_decifrado":true')
  })

  test('cifra que não abriu: endereco nulo e a marca falsa', () => {
    const impresso = detalheParaImprimir({ ...DETALHE, endereco: null })
    expect(impresso.endereco).toBeNull()
    expect(impresso.endereco_decifrado).toBe(false)
  })
})
