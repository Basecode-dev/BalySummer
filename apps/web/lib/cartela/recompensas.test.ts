import { describe, expect, test } from 'vitest'
import { diaRelativo, tempoRelativo } from '@/components/app/datas'
import { filtroDaAuditoria, rotuloDaAcao, urlDaAuditoria } from '@/lib/equipe/auditoria'
import {
  aguardaEnderecoECelular,
  etapasDaEntrega,
  fotosDasFaixas,
  imagemDaFaixa,
  pedeCorrecao,
  progressoAteAFaixa,
  seloDaRecompensa,
  tituloDaAtividadeDoBrinde,
  tituloDaAtividadeDoCupom,
} from './recompensas.ts'

describe('recompensas com as palavras do front do colega', () => {
  test('selo: estado do brinde; sem brinde, pela faixa', () => {
    expect(seloDaRecompensa(null, false)).toEqual({ rotulo: 'Bloqueada', classe: 'status--neutro' })
    expect(seloDaRecompensa(null, true)).toEqual({ rotulo: 'Desbloqueada', classe: 'status--ok' })
    expect(seloDaRecompensa('solicitado', true).rotulo).toBe('Em conferência')
    expect(seloDaRecompensa('aprovado', true).rotulo).toBe('Em conferência')
    expect(seloDaRecompensa('enviado', true)).toEqual({ rotulo: 'Enviada', classe: 'status--info' })
    expect(seloDaRecompensa('cancelado', true)).toEqual({ rotulo: 'Cancelada', classe: 'status--neutro' })
  })

  test('regulamento vs3 (S-12): "disponivel" (e o antigo "aguardando_endereco") aguarda o endereço e o celular', () => {
    expect(aguardaEnderecoECelular('disponivel')).toBe(true)
    expect(aguardaEnderecoECelular('aguardando_endereco')).toBe(true)
    expect(aguardaEnderecoECelular('solicitado')).toBe(false)
    expect(aguardaEnderecoECelular('nao_entregue')).toBe(false)
    expect(aguardaEnderecoECelular(null)).toBe(false)
    const aguardando = { rotulo: 'Aguardando endereço e celular', classe: 'status--alerta' }
    expect(seloDaRecompensa('disponivel', true)).toEqual(aguardando)
    expect(seloDaRecompensa('aguardando_endereco', true)).toEqual(aguardando)
    expect(etapasDaEntrega('disponivel', '2026-11-05T12:00:00.000Z', []).map((e) => e.feita)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
  })

  test('devolvido pelo auditor (aguardando com o texto do que corrigir): "Correção pedida"', () => {
    expect(pedeCorrecao('disponivel', 'O CEP não bate.')).toBe(true)
    expect(pedeCorrecao('disponivel', null)).toBe(false)
    expect(pedeCorrecao('disponivel', ' ')).toBe(false)
    expect(pedeCorrecao('solicitado', 'O CEP não bate.')).toBe(false)
    expect(seloDaRecompensa('disponivel', true, 'O CEP não bate.')).toEqual({
      rotulo: 'Correção pedida',
      classe: 'status--alerta',
    })
    expect(seloDaRecompensa('disponivel', true, null).rotulo).toBe('Aguardando endereço e celular')
    expect(seloDaRecompensa('enviado', true, 'texto antigo').rotulo).toBe('Enviada')
  })

  test('regulamento vs3, 9.11: "Não entregue" é o desfecho na última etapa, com a data dele', () => {
    expect(seloDaRecompensa('nao_entregue', true)).toEqual({ rotulo: 'Não entregue', classe: 'status--erro' })
    expect(tituloDaAtividadeDoBrinde('nao_entregue')).toBe('Recompensa não entregue')
    const etapas = etapasDaEntrega('nao_entregue', '2026-11-05T12:00:00.000Z', [
      { status: 'solicitado', em: '2026-11-05T12:00:00.000Z' },
      { status: 'aprovado', em: '2026-11-06T12:00:00.000Z' },
      { status: 'separado', em: '2026-11-07T12:00:00.000Z' },
      { status: 'enviado', em: '2026-11-08T12:00:00.000Z' },
      { status: 'nao_entregue', em: '2026-11-20T12:00:00.000Z' },
    ])
    expect(etapas.map((e) => [e.rotulo, e.feita, e.em])).toEqual([
      ['Desbloqueada', true, '2026-11-05T12:00:00.000Z'],
      ['Em conferência', true, '2026-11-05T12:00:00.000Z'],
      ['Separada', true, '2026-11-07T12:00:00.000Z'],
      ['Enviada', true, '2026-11-08T12:00:00.000Z'],
      ['Não entregue', true, '2026-11-20T12:00:00.000Z'],
    ])
    // Reenviado (9.9): de volta à separação, a etapa "Enviada" fica por fazer de novo.
    const reenvio = etapasDaEntrega('separado', '2026-11-05T12:00:00.000Z', [
      { status: 'solicitado', em: '2026-11-05T12:00:00.000Z' },
      { status: 'separado', em: '2026-11-07T12:00:00.000Z' },
      { status: 'enviado', em: '2026-11-08T12:00:00.000Z' },
      { status: 'separado', em: '2026-11-12T12:00:00.000Z' },
    ])
    expect(reenvio.map((e) => [e.rotulo, e.feita])).toEqual([
      ['Desbloqueada', true],
      ['Em conferência', true],
      ['Separada', true],
      ['Enviada', false],
      ['Entregue', false],
    ])
  })

  test('títulos da atividade recente', () => {
    expect(tituloDaAtividadeDoCupom('em_analise')).toBe('Cupom em análise')
    expect(tituloDaAtividadeDoCupom('aprovado')).toBe('Cupom validado')
    expect(tituloDaAtividadeDoCupom('reprovado')).toBe('Cupom recusado')
    expect(tituloDaAtividadeDoBrinde('aguardando_endereco')).toBe('Recompensa desbloqueada')
    expect(tituloDaAtividadeDoBrinde('solicitado')).toBe('Recompensa em conferência')
    expect(tituloDaAtividadeDoBrinde('enviado')).toBe('Recompensa enviada')
  })

  test('5 etapas: feitas até o estado atual, com a data do primeiro evento de cada uma', () => {
    const etapas = etapasDaEntrega('enviado', '2026-11-05T12:00:00.000Z', [
      { status: 'aguardando_endereco', em: '2026-11-05T12:00:00.000Z' },
      { status: 'solicitado', em: '2026-11-06T12:00:00.000Z' },
      { status: 'aprovado', em: '2026-11-07T12:00:00.000Z' },
      { status: 'separado', em: '2026-11-08T12:00:00.000Z' },
      { status: 'enviado', em: '2026-11-09T12:00:00.000Z' },
    ])
    expect(etapas.map((e) => [e.rotulo, e.feita, e.em])).toEqual([
      ['Desbloqueada', true, '2026-11-05T12:00:00.000Z'],
      ['Em conferência', true, '2026-11-06T12:00:00.000Z'],
      ['Separada', true, '2026-11-08T12:00:00.000Z'],
      ['Enviada', true, '2026-11-09T12:00:00.000Z'],
      ['Entregue', false, null],
    ])
  })

  test('brinde que já nasceu liberado: "Desbloqueada" usa a data da concessão; cancelado para onde estava', () => {
    const comEndereco = etapasDaEntrega('solicitado', '2026-11-05T12:00:00.000Z', [
      { status: 'solicitado', em: '2026-11-05T12:00:00.000Z' },
    ])
    expect(comEndereco.map((e) => e.feita)).toEqual([true, true, false, false, false])
    expect(comEndereco[0]?.em).toBe('2026-11-05T12:00:00.000Z')
    const cancelado = etapasDaEntrega('cancelado', '2026-11-05T12:00:00.000Z', [
      { status: 'solicitado', em: '2026-11-05T12:00:00.000Z' },
      { status: 'cancelado', em: '2026-11-06T12:00:00.000Z' },
    ])
    expect(cancelado.map((e) => e.feita)).toEqual([true, true, false, false, false])
  })

  test('arte da faixa só sem foto do administrador; progresso entre 0 e 100', () => {
    expect(imagemDaFaixa(75, null)).toBe('/img/premios/lista-mini-cooler.webp')
    expect(imagemDaFaixa(75, 'https://x.supabase.co/a.jpg')).toBe('https://x.supabase.co/a.jpg')
    expect(imagemDaFaixa(999, null)).toBeNull()
    expect(progressoAteAFaixa(66, 75)).toBe(88)
    expect(progressoAteAFaixa(300, 75)).toBe(100)
    expect(progressoAteAFaixa(-1, 75)).toBe(0)
  })

  test('foto do brinde em cada faixa da cartela (08/11): a do administrador, senão a arte; sem lista, o regulamento', () => {
    const doServidor = [
      { faixa_pontos: 30, nome: 'Ioiô Baly', imagem_url: null },
      { faixa_pontos: 75, nome: 'FD Baly + Cooler', imagem_url: 'https://x.supabase.co/cooler.jpg' },
      { faixa_pontos: 999, nome: 'Faixa sem arte', imagem_url: null },
    ]
    const fotos = fotosDasFaixas(doServidor)
    expect([...fotos.entries()]).toEqual([
      [30, { nome: 'Ioiô Baly', imagem: '/img/premios/lista-ioios.webp' }],
      [75, { nome: 'FD Baly + Cooler', imagem: 'https://x.supabase.co/cooler.jpg' }],
    ])
    const doRegulamento = fotosDasFaixas([])
    expect([...doRegulamento.keys()]).toEqual([30, 45, 60, 75, 90, 120, 150, 200])
    expect(doRegulamento.get(200)).toEqual({ nome: null, imagem: '/img/premios/lista-frasqueira.webp' })
    expect(fotosDasFaixas(null).size).toBe(8)
  })
})

describe('datas no formato do colega (fuso de São Paulo)', () => {
  const agora = new Date('2026-11-05T15:00:00.000Z') // 12:00 em São Paulo
  test('dia relativo: hoje, ontem, dd/mm', () => {
    expect(diaRelativo('2026-11-05T13:00:00.000Z', agora)).toBe('hoje')
    expect(diaRelativo('2026-11-04T13:00:00.000Z', agora)).toBe('ontem')
    expect(diaRelativo('2026-10-20T13:00:00.000Z', agora)).toBe('20/10')
    // 01:00 UTC do dia 5 ainda é dia 4 em São Paulo.
    expect(diaRelativo('2026-11-05T01:00:00.000Z', agora)).toBe('ontem')
  })

  test('tempo relativo dos avisos', () => {
    expect(tempoRelativo('2026-11-05T13:00:00.000Z', agora)).toBe('há 2 h')
    expect(tempoRelativo('2026-11-05T14:55:00.000Z', agora)).toBe('há 5 min')
    expect(tempoRelativo('2026-11-04T13:00:00.000Z', agora)).toBe('ontem')
    expect(tempoRelativo('2026-11-02T13:00:00.000Z', agora)).toBe('há 3 dias')
  })
})

describe('auditoria', () => {
  test('rótulo da ação: os do mockup; o resto vira a frase do código', () => {
    expect(rotuloDaAcao('cupom_aprovado')).toBe('Cupom validado')
    expect(rotuloDaAcao('ficha_aberta')).toBe('Ficha aberta')
    expect(rotuloDaAcao('endereco_visto')).toBe('Endereço lido')
    expect(rotuloDaAcao('estoque_ajustado')).toBe('Estoque ajustado')
  })

  test('S-24: o motivo interno, as consultas pela planilha e a reavaliação, com as palavras do histórico do cupom', () => {
    expect(rotuloDaAcao('cupom_motivo_interno')).toBe('Motivo interno da recusa')
    expect(rotuloDaAcao('cupom_consultado')).toBe('Cupom consultado na planilha')
    expect(rotuloDaAcao('cupom_reavaliado')).toBe('Cupom reavaliado pela gestão')
    expect(rotuloDaAcao('participante_consultado')).toBe('Participante consultado na planilha')
  })

  test('filtro da URL: só datas AAAA-MM-DD e cursor opaco', () => {
    expect(filtroDaAuditoria({ de: '2026-11-01', ate: '01/11/2026', cursor: 'abc_1', x: 'y' })).toEqual({
      de: '2026-11-01',
      cursor: 'abc_1',
    })
    expect(urlDaAuditoria({ de: '2026-11-01' }, 'c2')).toBe('/admin/auditoria?de=2026-11-01&cursor=c2')
  })
})
