import { describe, expect, test } from 'vitest'
import { diaRelativo, tempoRelativo } from '@/components/app/datas'
import { filtroDaAuditoria, rotuloDaAcao, urlDaAuditoria } from '@/lib/equipe/auditoria'
import {
  emailDaResposta,
  esperaConfirmacao,
  etapasDaEntrega,
  fotosDasFaixas,
  imagemDaFaixa,
  progressoAteAFaixa,
  seloDaRecompensa,
  tituloDaAtividadeDoBrinde,
  tituloDaAtividadeDoCupom,
} from './recompensas.ts'

describe('recompensas com as palavras do front do colega', () => {
  test('selo: estado do brinde; sem brinde, pela faixa', () => {
    expect(seloDaRecompensa(null, false)).toEqual({ rotulo: 'Bloqueada', classe: 'status--neutro' })
    expect(seloDaRecompensa(null, true)).toEqual({ rotulo: 'Desbloqueada', classe: 'status--ok' })
    expect(seloDaRecompensa('aguardando_endereco', true).rotulo).toBe('Desbloqueada')
    expect(seloDaRecompensa('solicitado', true).rotulo).toBe('Endereço confirmado')
    expect(seloDaRecompensa('aprovado', true).rotulo).toBe('Endereço confirmado')
    expect(seloDaRecompensa('enviado', true)).toEqual({ rotulo: 'Enviada', classe: 'status--info' })
    expect(seloDaRecompensa('cancelado', true)).toEqual({ rotulo: 'Cancelada', classe: 'status--neutro' })
  })

  test('regulamento novo: "disponivel" (e o antigo "aguardando_endereco") pede "Confirmar entrega"', () => {
    expect(esperaConfirmacao('disponivel')).toBe(true)
    expect(esperaConfirmacao('aguardando_endereco')).toBe(true)
    expect(esperaConfirmacao('solicitado')).toBe(false)
    expect(esperaConfirmacao(null)).toBe(false)
    expect(seloDaRecompensa('disponivel', true)).toEqual({ rotulo: 'Desbloqueada', classe: 'status--ok' })
    expect(etapasDaEntrega('disponivel', '2026-11-05T12:00:00.000Z', []).map((e) => e.feita)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
  })

  test('títulos da atividade recente', () => {
    expect(tituloDaAtividadeDoCupom('em_analise')).toBe('Cupom em análise')
    expect(tituloDaAtividadeDoCupom('aprovado')).toBe('Cupom validado')
    expect(tituloDaAtividadeDoCupom('reprovado')).toBe('Cupom recusado')
    expect(tituloDaAtividadeDoBrinde('aguardando_endereco')).toBe('Recompensa desbloqueada')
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
      ['Endereço confirmado', true, '2026-11-06T12:00:00.000Z'],
      ['Separada', true, '2026-11-08T12:00:00.000Z'],
      ['Enviada', true, '2026-11-09T12:00:00.000Z'],
      ['Entregue', false, null],
    ])
  })

  test('brinde que já nasceu com endereço: "Desbloqueada" usa a data da concessão; cancelado para onde estava', () => {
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

describe('e-mail da confirmação de entrega (decisão do responsável)', () => {
  test('só o e-mail mascarado do serviço; sem o campo, ou aberto, nada', () => {
    expect(emailDaResposta({ email: 'a***@g***.com' })).toBe('a***@g***.com')
    // O formato que o serviço devolve (`mascararEmail` do core): só o começo do nome aparece, o domínio fica.
    expect(emailDaResposta({ email: 'p***@teste.local' })).toBe('p***@teste.local')
    expect(emailDaResposta({ email: 'a***@gmail.com' })).toBe('a***@gmail.com')
    expect(emailDaResposta({ email: 'ana***@gmail.com' })).toBe('ana***@gmail.com')
    expect(emailDaResposta({ email: 'anas***@gmail.com' })).toBeNull()
    expect(emailDaResposta({ email: '***@' })).toBeNull()
    expect(emailDaResposta({ resumo: 'x' })).toBeNull()
    expect(emailDaResposta({ email: 'ana@gmail.com' })).toBeNull()
    expect(emailDaResposta({ email: 12 })).toBeNull()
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

  test('filtro da URL: só datas AAAA-MM-DD e cursor opaco', () => {
    expect(filtroDaAuditoria({ de: '2026-11-01', ate: '01/11/2026', cursor: 'abc_1', x: 'y' })).toEqual({
      de: '2026-11-01',
      cursor: 'abc_1',
    })
    expect(urlDaAuditoria({ de: '2026-11-01' }, 'c2')).toBe('/admin/auditoria?de=2026-11-01&cursor=c2')
  })
})
