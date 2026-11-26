import { describe, expect, test } from 'vitest'
import { IDADES_DA_FILA, saidaResumo } from '@baly/core/painel'
import type { SaidaResumoCompleto, SaidaResumoLogistica } from '@baly/core/painel'
import { textoDoResumo } from './resumo.ts'

const BRINDE = {
  premio_id: 7,
  nome: 'Ioiô Baly',
  modelo: 'Ioiô azul',
  faixa_pontos: 50,
  ativo: true,
  disponivel: 4,
  em_conferencia: 2,
  com_logistica: 3,
  enviados: 5,
  entregues: 9,
  cancelados: 1,
  estoque_total: 100,
  estoque_restante: -2,
  por_modelo: false,
}
const PRAZOS = { em_dia: 6, ate_7_dias: 2, ate_3_dias: 1, atrasados: 1 }
const HOJE = {
  cadastros: 12,
  cupons_enviados: 30,
  cupons_aprovados: 20,
  cupons_recusados: 5,
  pontos_creditados: 80,
  brindes_concedidos: 3,
  resgates_confirmados: 2,
  resgates_enviados: 1,
  resgates_entregues: 0,
}

const COMPLETA: SaidaResumoCompleto = {
  visao: 'completa',
  atualizado_em: '2026-11-12T13:00:00.000Z',
  noturno_em: '2026-11-12T06:10:00.000Z',
  hoje: HOJE,
  totais: {
    participantes: 1200,
    participantes_com_cupom: 800,
    cupons_enviados: 3000,
    cupons_aprovados: 2500,
    cupons_recusados: 300,
    pontos_creditados: 9000,
    brindes_concedidos: 120,
    brindes_entregues: 80,
  },
  serie: [{ ...HOJE, dia: '2026-11-12' }],
  fila: {
    total: 40,
    mais_antigo_em: '2026-11-03T15:00:00.000Z',
    por_idade: IDADES_DA_FILA.map((faixa, i) => ({ faixa, total: 10 - i })),
    // S-18: o texto curto da CLI fica nas faixas; os dias vão no --json.
    por_dia: null,
    fora_do_prazo: 6,
  },
  analise: { decisoes_7d: 700, taxa_aprovacao_7d: 88.5, mediana_horas_7d: 20.5, p90_horas_7d: 70 },
  equipe_7d: [{ nome: 'Ana R.', papel: 'auditor', aprovados: 300, recusados: 40 }],
  participantes_por_uf: [{ uf: 'SP', total: 700 }],
  pontos_por_faixa: [{ de: 0, ate: null, participantes: 1200 }],
  funil: {
    cadastros: 1200,
    com_cupom: 800,
    com_aprovado: 700,
    atingiram_faixa: 300,
    confirmaram_resgate: 200,
    receberam_brinde: 80,
  },
  produtos: [],
  horarios: Array.from({ length: 24 }, (_, hora) => ({ hora, cupons: 0 })),
  lojas_por_uf: [],
  documentos: { nfce: 2400, nfe: 100 },
  brindes_por_faixa: [BRINDE],
  prazos: PRAZOS,
  prazos_por_dia: null,
}

const LOGISTICA: SaidaResumoLogistica = {
  visao: 'logistica',
  atualizado_em: '2026-11-12T13:00:00.000Z',
  noturno_em: null,
  hoje: { resgates_confirmados: 2, resgates_enviados: 1, resgates_entregues: 0 },
  serie: [],
  pedidos: { em_conferencia: 2, aprovado: 3, separado: 1, enviado: 5, entregue: 9 },
  brindes_por_faixa: [BRINDE, { ...BRINDE, premio_id: 8, modelo: 'Ioiô verde', faixa_pontos: 100, ativo: false }],
  prazos: PRAZOS,
  prazos_por_dia: null,
}

describe('saída legível do resumo (12/11)', () => {
  test('os exemplos seguem o contrato', () => {
    expect(saidaResumo.safeParse(COMPLETA).success).toBe(true)
    expect(saidaResumo.safeParse(LOGISTICA).success).toBe(true)
  })

  test('visão completa: hoje, totais, fila e prazos, no fuso de São Paulo', () => {
    expect(textoDoResumo(COMPLETA)).toBe(
      [
        'Resumo · atualizado em 12/11 10:00 (instantâneo de até 60 s) · madrugada em 12/11 03:10',
        'Hoje: 12 cadastros · 30 cupons enviados (20 aprovados, 5 recusados) · 80 pontos · 3 brindes concedidos',
        'Brindes hoje: 2 liberados · 1 enviados · 0 entregues',
        'Totais: 1200 participantes (800 com cupom) · 3000 cupons (2500 aprovados, 300 recusados) · 9000 pontos · ' +
          '120 brindes (80 entregues)',
        'Fila: 40 cupons · mais antigo de 03/11 12:00 · 6 acima da referência interna (mais de 10 dias úteis)',
        'Fila por idade (dias úteis): 0-1: 10 · 2-3: 9 · 4-5: 8 · 6-10: 7 · mais de 10: 6',
        'Prazos de postagem (30 dias): 6 em dia · 2 vencem em até 7 dias · 1 em até 3 dias · 1 atrasados',
      ].join('\n'),
    )
  })

  test('fila vazia: sem "mais antigo"', () => {
    const vazia = { ...COMPLETA.fila, total: 0, mais_antigo_em: null, fora_do_prazo: 0 }
    expect(textoDoResumo({ ...COMPLETA, fila: vazia })).toContain('Fila: 0 cupons · 0 acima da referência interna')
  })

  test('visão da logística: só pedidos, estoque das faixas e prazos (nada da visão completa)', () => {
    const texto = textoDoResumo(LOGISTICA)
    expect(texto).toBe(
      [
        'Resumo da logística · atualizado em 12/11 10:00 (instantâneo de até 60 s) · madrugada ainda não calculada',
        'Hoje: 2 brindes liberados · 1 enviados · 0 entregues',
        'Pedidos: 2 em conferência · 3 aprovados · 1 separados · 5 enviados · 9 entregues',
        'Brindes por faixa:',
        '  Ioiô azul (50 pontos): 3 com a logística · estoque -2 de 100',
        '  Ioiô verde (100 pontos, inativa): 3 com a logística · estoque -2 de 100',
        'Prazos de postagem (30 dias): 6 em dia · 2 vencem em até 7 dias · 1 em até 3 dias · 1 atrasados',
      ].join('\n'),
    )
    for (const daCompleta of ['cadastros', 'Totais', 'Fila']) expect(texto).not.toContain(daCompleta)
  })
})
