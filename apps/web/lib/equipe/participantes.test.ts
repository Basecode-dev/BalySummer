import { describe, expect, test } from 'vitest'
import { ERROS_DO_REAVALIAR } from '@baly/core/moderacao'
import {
  argumentosDoCarregarMais,
  detalheDoHistorico,
  protocoloDaRota,
  reavaliacaoEnviavel,
  rotaDoCupom,
  termoDaBusca,
  textoDaFalhaDaReavaliacao,
} from './participantes.ts'
import type { SituacaoDaReavaliacao } from './participantes.ts'
import { correcaoDePontosEnviavel, pareceCelular, previaDaCorrecao, textoDaFalhaDaCorrecao } from './participantes.ts'
import type { SituacaoDaCorrecao } from './participantes.ts'

/**
 * Regras de tela da planilha de participantes (S-24), puras. **Quem barra é o servidor** (o Zod do serviço e o banco):
 * aqui só se decide o que a tela oferece e como ela fala, para a gestão não clicar no que vai ser recusado.
 */

describe('o protocolo do atalho e da rota', () => {
  test('o atalho: aparado e em maiúsculas vira a rota do cupom; fora do formato, nada', () => {
    expect(rotaDoCupom(' c-123 ')).toBe('/admin/participantes/cupom/C-123')
    expect(rotaDoCupom('C-1')).toBe('/admin/participantes/cupom/C-1')
    for (const ruim of ['', '123', 'C-', 'C-0', 'C-01', 'C-1234567890123', 'C-12/../x', 'BALY-2026-000041'])
      expect(rotaDoCupom(ruim)).toBeNull()
  })

  test('a rota: o segmento da URL (com minúsculas ou codificado) vira o protocolo; o resto, nada', () => {
    expect(protocoloDaRota('C-12')).toBe('C-12')
    expect(protocoloDaRota('c-12')).toBe('C-12')
    expect(protocoloDaRota('C%2D12')).toBe('C-12')
    expect(protocoloDaRota('%E0%A4%A')).toBeNull()
    expect(protocoloDaRota('X-12')).toBeNull()
  })
})

describe('a busca pelo nome', () => {
  test('vazia (ou só espaços) volta à lista inteira; de 3 a 60 depois de aparar, busca; o resto, recusa na tela', () => {
    expect(termoDaBusca('')).toEqual({ ok: true, termo: null })
    expect(termoDaBusca('   ')).toEqual({ ok: true, termo: null })
    expect(termoDaBusca('  Ana ')).toEqual({ ok: true, termo: 'Ana' })
    expect(termoDaBusca('ab')).toEqual({ ok: false })
    expect(termoDaBusca('a'.repeat(60))).toEqual({ ok: true, termo: 'a'.repeat(60) })
    expect(termoDaBusca('a'.repeat(61))).toEqual({ ok: false })
  })
})

describe('o "Carregar mais" da planilha', () => {
  test('repete o termo da lista que está na tela (não o que está digitado agora) e leva o cursor', () => {
    expect(argumentosDoCarregarMais({ aplicada: 'ana', valor: 'outro termo', cursor: 'bFsi' })).toEqual(['ana', 'bFsi'])
    expect(argumentosDoCarregarMais({ aplicada: null, valor: 'digitado sem buscar', cursor: 'bFsj' })).toEqual([
      '',
      'bFsj',
    ])
  })

  test('sem cursor (a última página), nada a pedir', () => {
    expect(argumentosDoCarregarMais({ aplicada: 'ana', valor: 'ana', cursor: null })).toBeNull()
  })
})

describe('o quadro Reavaliar', () => {
  const pronta: SituacaoDaReavaliacao = {
    fotoVista: true,
    decisao: 'aprovar',
    correcaoEnviavel: false,
    paginaExigida: false,
    confere: false,
    justificativa: 'Foto do SAC confere.',
    confirmado: true,
    enviando: false,
  }

  test('pronta: envia; cada condição que falta desliga o botão', () => {
    expect(reavaliacaoEnviavel(pronta)).toBe(true)
    expect(reavaliacaoEnviavel({ ...pronta, fotoVista: false })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, confirmado: false })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, enviando: true })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, justificativa: '  curta   ' })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, justificativa: 'x'.repeat(201) })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, justificativa: ` ${'x'.repeat(200)} ` })).toBe(true)
    expect(reavaliacaoEnviavel({ ...pronta, paginaExigida: true })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, paginaExigida: true, confere: true })).toBe(true)
    expect(reavaliacaoEnviavel({ ...pronta, decisao: 'corrigir' })).toBe(false)
    expect(reavaliacaoEnviavel({ ...pronta, decisao: 'corrigir', correcaoEnviavel: true })).toBe(true)
  })

  test('cada erro do contrato tem texto; os da moderação que mandam recusar ou liberar falam da reavaliação', () => {
    for (const erro of ERROS_DO_REAVALIAR) expect(textoDaFalhaDaReavaliacao(erro, 'do serviço')).not.toBe('')
    expect(textoDaFalhaDaReavaliacao('foto_nao_vista', 'x')).toBe('Abra a foto do cupom antes de reavaliar.')
    expect(textoDaFalhaDaReavaliacao('correcao_zera', 'x')).toBe(
      'A correção zera os pontos: o cupom continua recusado.',
    )
    expect(textoDaFalhaDaReavaliacao('conta_impedida', 'x')).toBe(
      'Participante impedido pelo regulamento: o cupom continua recusado.',
    )
    expect(textoDaFalhaDaReavaliacao('chave_em_uso', 'Texto do serviço.')).toBe('Texto do serviço.')
  })
})

describe('o detalhe de cada linha do histórico', () => {
  test('pontos, crédito, motivo interno e página, pelas chaves que o banco manda; o resto, nada', () => {
    expect(detalheDoHistorico('cupom_recebido', { pontos: 11 })).toBe('11 pts declarados')
    expect(detalheDoHistorico('cupom_aprovado', { pontos: 11, creditados: 9, corrigido: false })).toBe(
      '11 pts aprovados · 9 creditados',
    )
    expect(detalheDoHistorico('cupom_aprovado', { pontos: 8, creditados: 8, corrigido: true, pagina: 'confere' })).toBe(
      '8 pts aprovados · 8 creditados · com correção · página oficial: Confere',
    )
    expect(detalheDoHistorico('cupom_motivo_interno', { motivo: 'fraude' })).toBe('Suspeita de fraude')
    expect(detalheDoHistorico('cupom_motivo_interno', { motivo: 'inventado' })).toBeNull()
    expect(detalheDoHistorico('cupom_reavaliado', { decisao: 'corrigir', pontos: 8, creditados: 5 })).toBe(
      'Aprovado com correção na reavaliação · 8 pts aprovados · 5 creditados',
    )
    expect(detalheDoHistorico('cupom_reprovado', { motivo: 9, pagina: 'diverge' })).toBe('página oficial: Diverge')
    expect(detalheDoHistorico('cupom_liberado', {})).toBeNull()
  })
})

describe('S-26: a prévia e o envio do "Corrigir pontos"', () => {
  const PREVIA = {
    acumulado: 50,
    creditados: 30,
    teto: 200,
    brindes: [
      { nome: 'Fardo', faixa_pontos: 45, status: 'disponivel' },
      { nome: 'Cooler', faixa_pontos: 75, status: 'enviado' },
    ],
  }

  test('para mais: a diferença até o teto, sem mexer nos brindes', () => {
    expect(previaDaCorrecao(PREVIA, 30, 60)).toEqual({
      lancamento: 30,
      acumulado: 80,
      tetoAtingido: false,
      cancelados: [],
      mantidos: [],
    })
    expect(previaDaCorrecao({ ...PREVIA, acumulado: 190 }, 30, 60)).toMatchObject({ lancamento: 10, acumulado: 200 })
    expect(previaDaCorrecao({ ...PREVIA, acumulado: 200 }, 30, 60)).toMatchObject({ lancamento: 0, tetoAtingido: true })
  })

  test('para menos: sai só o que o cupom creditou; o brinde abaixo da faixa é cancelado, o enviado fica', () => {
    expect(previaDaCorrecao(PREVIA, 30, 0)).toEqual({
      lancamento: -30,
      acumulado: 20,
      tetoAtingido: false,
      cancelados: [{ nome: 'Fardo', faixa: 45, situacao: 'aguardando a confirmação' }],
      mantidos: [{ nome: 'Cooler', faixa: 75, situacao: 'enviado' }],
    })
    // O teto já tinha cortado este cupom (creditou 10 de 30): para 20, nada sai.
    expect(previaDaCorrecao({ ...PREVIA, creditados: 10 }, 30, 20)).toMatchObject({ lancamento: 0, cancelados: [] })
  })

  test('pronta: envia; cada condição que falta desliga o botão', () => {
    const pronta: SituacaoDaCorrecao = {
      fotoVista: true,
      itensValidos: true,
      mudou: true,
      tetoAtingido: false,
      justificativa: 'A foto mostra 250 ml.',
      confirmado: true,
      enviando: false,
    }
    expect(correcaoDePontosEnviavel(pronta)).toBe(true)
    for (const falta of [
      { fotoVista: false },
      { itensValidos: false },
      { mudou: false },
      { tetoAtingido: true },
      { justificativa: '  curta  ' },
      { justificativa: 'x'.repeat(201) },
      { confirmado: false },
      { enviando: true },
    ]) {
      expect(correcaoDePontosEnviavel({ ...pronta, ...falta })).toBe(false)
    }
  })

  test('as recusas com a palavra desta tela; as outras, o texto do serviço', () => {
    expect(textoDaFalhaDaCorrecao('foto_nao_vista', 'x')).toBe('Abra a foto do cupom antes de corrigir.')
    expect(textoDaFalhaDaCorrecao('teto_de_pontos', 'x')).toBe(
      'A pessoa já tem os 200 pontos da campanha: não há pontos a mais para creditar.',
    )
    expect(textoDaFalhaDaCorrecao('cupom_ja_corrigido', 'do serviço')).toBe('do serviço')
  })
})

describe('S-27: a cara de celular da busca (a mesma regra do núcleo)', () => {
  test.each([
    ['(48) 99671-0238', true],
    ['+55 48 9671-0238', true],
    ['48996710238', true],
    ['Carlos', false],
    ['Ana 48996710238', false],
    ['123456789', false],
  ])('%s → %s', (texto, esperado) => {
    expect(pareceCelular(texto)).toBe(esperado)
  })
})
