import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { linhaDaAuditoria, textoDaAuditoria } from './auditoria.ts'
import { lerValor, textoDaConfig } from './config.ts'
import { textoDoPainel } from './painel.ts'
import { hojeEmSaoPaulo, lerDia, quando } from './painelCli.ts'

describe('saída legível do painel (S-08)', () => {
  test('auditoria: "hora · Ana R. (auditor) · cupom_aprovado · C-123", com o id para o alerta visto', () => {
    const linha = linhaDaAuditoria({
      id: 905,
      em: '2026-10-25T17:02:10.654Z',
      autor: { nome: 'Ana R.', papel: 'auditor' },
      acao: 'cupom_aprovado',
      alvo: 'C-123',
      dados: { pontos: 4 },
      alerta: false,
      visto: null,
    })
    expect(linha).toBe('#905 25/10 14:02 · Ana R. (auditor) · cupom_aprovado · C-123')
  })

  test('auditoria: "sistema", alerta pendente e alerta visto; mais páginas pelo cursor', () => {
    const texto = textoDaAuditoria({
      itens: [
        {
          id: 2,
          em: '2026-10-25T03:00:00.000Z',
          autor: 'sistema',
          acao: 'cupom_recebido',
          alvo: 'C-9',
          dados: {},
          alerta: false,
          visto: null,
        },
        {
          id: 1,
          em: '2026-10-25T03:00:00.000Z',
          autor: { nome: 'Bruno C.', papel: 'gestao' },
          acao: 'configuracao_alterada',
          alvo: 'captcha_ativo',
          dados: {},
          alerta: true,
          visto: null,
        },
      ],
      proximo_cursor: 'dTE',
    })
    expect(texto).toBe(
      [
        '#2 25/10 00:00 · sistema · cupom_recebido · C-9',
        '#1 25/10 00:00 · Bruno C. (gestao) · configuracao_alterada · captcha_ativo · ALERTA pendente',
        'Mais: --cursor dTE',
      ].join('\n'),
    )
  })

  test('painel: só os números, estoque baixo em porcentagem', () => {
    const texto = textoDoPainel({
      atualizado_em: '2026-10-25T13:00:00.000Z',
      participantes: { total: 120, hoje: 7 },
      cupons: { na_fila: 9, aprovados_hoje: 4, reprovados_hoje: 2 },
      pontos: { emitidos: 812 },
      resgates: { solicitado: 1, aprovado: 2, separado: 0, enviado: 3, entregue: 5, cancelado: 1 },
      estoque_baixo: [{ premio_id: 3, modelo: 'Mochila', pct_restante: 2.5 }],
      alertas_nao_vistos: 6,
    })
    expect(texto).toContain('Participantes: 120 (7 hoje)')
    expect(texto).toContain('Cupons: 9 na fila · 4 aprovados hoje · 2 reprovados hoje')
    expect(texto).toContain('Estoque baixo: Mochila (2,5%)')
    expect(texto).toContain('Alertas não vistos: 6')
  })

  test('config: valor, tipo, faixa e se muda pelo painel', () => {
    const base = { aceita_nulo: false, inteiro: true, formato: null, descricao: null, atualizado_em: null }
    expect(
      textoDaConfig({
        itens: [
          {
            ...base,
            chave: 'captcha_ativo',
            valor: true,
            tipo: 'boolean',
            minimo: null,
            maximo: null,
            so_migracao: false,
          },
          { ...base, chave: 'max_cupons_dia', valor: 5, tipo: 'number', minimo: 1, maximo: 50, so_migracao: true },
        ],
      }),
    ).toBe(
      ['captcha_ativo = true (boolean) · muda pelo painel', 'max_cupons_dia = 5 (number, 1–50) · só por migração'].join(
        '\n',
      ),
    )
  })
})

describe('opções do painel', () => {
  test('quando e hoje no fuso de São Paulo (UTC−3)', () => {
    expect(quando('2026-10-25T02:30:00.000Z')).toBe('24/10 23:30')
    expect(hojeEmSaoPaulo(new Date('2026-10-25T02:30:00.000Z'))).toBe('2026-10-24')
    expect(lerDia('hoje', '--de', new Date('2026-10-25T12:00:00.000Z'))).toBe('2026-10-25')
    expect(lerDia(undefined, '--de')).toBeUndefined()
    expect(() => lerDia('25/10/2026', '--de')).toThrow(ErroDeUso)
  })

  test('--valor é JSON (texto solto é erro de uso)', () => {
    expect(lerValor('true')).toBe(true)
    expect(lerValor('5')).toBe(5)
    expect(lerValor('"texto"')).toBe('texto')
    expect(() => lerValor('sim')).toThrow(ErroDeUso)
  })
})
