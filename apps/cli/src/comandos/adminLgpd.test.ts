import { describe, expect, test } from 'vitest'
import type { SaidaLgpdListar, SaidaLgpdVer } from '@baly/core/admin'
import { ErroDeUso } from '../saida.ts'
import { lgpd, textoDaExclusaoLgpd, textoDaListaLgpd, textoDoMotivo, textoDoPedidoLgpd } from './adminLgpd.ts'

/** `pnpm cli admin lgpd …` (S-10): o texto do atendimento e as conferências de uso antes de qualquer chamada. */

/** O que a lista e o detalhe têm em comum: o detalhe não tem `a_concluir` (tem o fim do login e as ações). */
const BASE: Omit<SaidaLgpdListar['itens'][number], 'a_concluir'> = {
  protocolo: 'LGPD-000123',
  tipo: 'exclusao',
  status: 'pendente',
  em: '2026-11-12T13:00:00.000Z',
  prazo_ate: '2026-11-28T02:59:59.000Z',
  prazo_situacao: 'vencendo',
  executado_em: null,
  disponivel_ate: null,
  baixado_em: null,
  resposta_motivo: null,
}

const PEDIDO: SaidaLgpdListar['itens'][number] = { ...BASE, a_concluir: false }

const DETALHE: SaidaLgpdVer = {
  ...BASE,
  executado_por_nome: null,
  login_encerrado_em: null,
  conta: 'ativa',
  acesso_pendente: 'LGPD-000122',
  cupons_na_fila: ['C-12', 'C-13'],
  cupons_na_fila_total: 60,
  brindes_a_caminho: ['BALY-2026-000001'],
  brindes_a_cancelar: [{ protocolo: 'BALY-2026-000002', status: 'separado' }],
  brindes_entregues: 2,
  // Com trava, o núcleo tira o excluir das ações (responder continua).
  travas: [
    { tipo: 'acesso_pendente', protocolo: 'LGPD-000122' },
    { tipo: 'cupons_na_fila', protocolos: ['C-12', 'C-13'], mais: 58 },
    { tipo: 'brindes_a_caminho', protocolos: ['BALY-2026-000001'] },
  ],
  acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: true },
}

describe('admin lgpd: texto da lista e do pedido (só protocolos, situações, prazos e contagens)', () => {
  test('lista: os totais do menu primeiro, um pedido por linha, o prazo em São Paulo e a situação dele', () => {
    const texto = textoDaListaLgpd({
      itens: [PEDIDO, { ...PEDIDO, protocolo: 'LGPD-000124', status: 'respondido', prazo_situacao: null }],
      proximo_cursor: 'YTEw',
      pendentes: 3,
      vencendo: 1,
      vencidos: 0,
      a_concluir: 0,
    })
    expect(texto.split('\n')).toEqual([
      'Pendentes: 3 · vencendo em até 3 dias: 1 · vencidos: 0',
      'LGPD-000123 · exclusão · pendente · aberto em 12/11/2026 · prazo 27/11/2026 (vence em até 3 dias)',
      'LGPD-000124 · exclusão · respondido · aberto em 12/11/2026 · prazo 27/11/2026',
      'Mais: --cursor YTEw',
    ])
  })

  test('lista: a exclusão feita com o acesso ainda aberto aparece no total e na própria linha', () => {
    const feita = {
      ...PEDIDO,
      status: 'executado',
      prazo_situacao: null,
      executado_em: '2026-11-13T13:00:00.000Z',
    } as const
    const texto = textoDaListaLgpd({
      itens: [{ ...feita, a_concluir: true }],
      proximo_cursor: null,
      pendentes: 0,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 2,
    })
    expect(texto.split('\n')).toEqual([
      'Pendentes: 0 · vencendo em até 3 dias: 0 · vencidos: 0 · com o acesso a encerrar: 2',
      'LGPD-000123 · exclusão · atendido · acesso não encerrado · aberto em 12/11/2026 · prazo 27/11/2026',
    ])
  })

  test('pedido: o que trava a exclusão e as ações; o motivo da resposta pelo texto do titular', () => {
    const texto = textoDoPedidoLgpd(DETALHE)
    expect(texto).toContain('Acesso pendente do titular: LGPD-000122 (libere antes)')
    expect(texto).toContain('Cupons na fila (60): C-12, C-13 … (decida antes)')
    expect(texto).toContain('Brindes a caminho: BALY-2026-000001 (espere a entrega)')
    expect(texto).toContain('A exclusão cancela: BALY-2026-000002 (separado)')
    expect(texto).toContain('Ações: responder --motivo analise_de_fraude|obrigacao_legal')
    expect(textoDoPedidoLgpd({ ...DETALHE, travas: [], acoes: { ...DETALHE.acoes, excluir: true } })).toContain(
      'Ações: excluir --confirmar · responder --motivo analise_de_fraude|obrigacao_legal',
    )
    const respondido = textoDoPedidoLgpd({
      ...DETALHE,
      status: 'respondido',
      prazo_situacao: null,
      resposta_motivo: 'obrigacao_legal',
      executado_em: '2026-11-13T13:00:00.000Z',
      executado_por_nome: 'Gestão Teste',
      acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: false },
    })
    expect(respondido).toContain(`Resposta: ${textoDoMotivo('obrigacao_legal')}`)
    expect(respondido).toContain('Respondido em 13/11/2026')
    expect(respondido).toContain('por Gestão Teste')
    expect(respondido).not.toContain('Cupons na fila')
    expect(respondido).toContain('Ações: nenhuma')
  })

  test('exclusão executada sem o fim do login: o texto manda repetir o excluir', () => {
    const texto = textoDoPedidoLgpd({
      ...DETALHE,
      status: 'executado',
      prazo_situacao: null,
      executado_em: '2026-11-13T13:00:00.000Z',
      acoes: { liberar: false, excluir: false, concluir_exclusao: true, responder: false },
    })
    expect(texto).toContain('Login ainda não encerrado: rode o excluir de novo para concluir.')
    expect(texto).toContain('Ações: excluir --confirmar (concluir)')
  })
})

describe('admin lgpd excluir: o resultado, sem dado do titular', () => {
  const FEITO = { protocolo: 'LGPD-000123', repetido: false, cancelados: 1, login_encerrado: true } as const

  test('e-mail enviado, não enviado (sem transporte ou falha) e não tentado (o acesso já estava encerrado)', () => {
    expect(textoDaExclusaoLgpd({ ...FEITO, email_enviado: true }).split('\n')).toEqual([
      'Dados excluídos: LGPD-000123.',
      'Brindes cancelados: 1 · login encerrado · e-mail ao titular: enviado',
    ])
    expect(textoDaExclusaoLgpd({ ...FEITO, email_enviado: false })).toContain('e-mail ao titular: não enviado')
    const repetido = textoDaExclusaoLgpd({ ...FEITO, repetido: true, cancelados: 0, email_enviado: null })
    expect(repetido.split('\n')).toEqual([
      'Exclusão de LGPD-000123 concluída (já executada antes).',
      'Brindes cancelados: 0 · login encerrado · e-mail ao titular: não tentado (o acesso já estava encerrado)',
    ])
    expect(repetido).not.toContain('não enviado')
  })
})

describe('admin lgpd: conferências de uso antes de qualquer sessão ou chamada', () => {
  const rodar = (args: string[]) => lgpd.executar({ raiz: '.', args })

  test.each([
    [['apagar', '--protocolo', 'LGPD-000123'], 'Use admin lgpd'],
    [['ver'], 'Informe --protocolo'],
    [['excluir', '--protocolo', 'LGPD-000123'], '--confirmar'],
    [['responder', '--protocolo', 'LGPD-000123'], 'Informe --motivo'],
  ])('%j → erro de uso (%s)', async (args, trecho) => {
    const erro = await rodar(args).catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(ErroDeUso)
    expect(erro instanceof Error ? erro.message : '').toContain(trecho)
  })
})
