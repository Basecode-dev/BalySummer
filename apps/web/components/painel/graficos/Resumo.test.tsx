import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { IDADES_DA_FILA, saidaResumoCompleto, saidaResumoLogistica } from '@baly/core/painel/esquemas'
import type { SaidaResumo, SaidaResumoCompleto, SaidaResumoLogistica } from '@baly/core/painel/esquemas'
import { px } from '@/components/painel/colega'
import { gx } from './classes.ts'

/**
 * A tela "Resumo" renderizada como o servidor manda ao navegador, com as leituras dubladas (nada é chamado de
 * verdade): a visão completa e a da logística, os estados vazios, o destaque do estoque negativo e da fila fora do
 * prazo, e a acessibilidade (cada gráfico com `role="img"` e resumo, e a tabela para leitor de tela).
 */
const leituras = vi.hoisted(() => ({
  eu: vi.fn(),
  resumo: vi.fn(),
}))
vi.mock('@/lib/dados/equipe', () => ({ lerEu: leituras.eu, lerResumo: leituras.resumo }))
vi.mock('next/navigation', () => ({
  redirect: (rota: string) => {
    throw new Error(`redirect ${rota}`)
  },
}))

const { default: Resumo } = await import('../../../app/admin/(painel)/resumo/page.tsx')

const dias = Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2026, 9, 13 + i)).toISOString().slice(0, 10))
const zerosDoDia = {
  cadastros: 0,
  cupons_enviados: 0,
  cupons_aprovados: 0,
  cupons_recusados: 0,
  pontos_creditados: 0,
  brindes_concedidos: 0,
  resgates_confirmados: 0,
  resgates_enviados: 0,
  resgates_entregues: 0,
}
const brinde = {
  premio_id: 1,
  nome: 'Ioiô',
  modelo: 'Ioiô Baly',
  faixa_pontos: 100,
  ativo: true,
  disponivel: 3,
  em_conferencia: 2,
  com_logistica: 1,
  enviados: 1,
  entregues: 4,
  cancelados: 1,
  estoque_total: 8,
  estoque_restante: -3,
  por_modelo: false,
}

const COMPLETO: SaidaResumoCompleto = saidaResumoCompleto.parse({
  visao: 'completa',
  atualizado_em: '2026-11-12T15:30:00.000Z',
  noturno_em: '2026-11-12T06:05:00.000Z',
  hoje: { ...zerosDoDia, cadastros: 12, cupons_enviados: 40, cupons_aprovados: 30, cupons_recusados: 5 },
  totais: {
    participantes: 1200,
    participantes_com_cupom: 600,
    cupons_enviados: 4000,
    cupons_aprovados: 3000,
    cupons_recusados: 500,
    pontos_creditados: 45_000,
    brindes_concedidos: 11,
    brindes_entregues: 4,
  },
  serie: dias.map((dia, i) => ({
    ...zerosDoDia,
    dia,
    cadastros: i,
    cupons_enviados: 2 * i,
    cupons_aprovados: i,
    pontos_creditados: 10 * i,
  })),
  fila: {
    total: 30,
    mais_antigo_em: '2026-10-25T12:00:00.000Z',
    por_idade: IDADES_DA_FILA.map((faixa, i) => ({ faixa, total: i + 1 })),
    fora_do_prazo: 5,
  },
  analise: { decisoes_7d: 350, taxa_aprovacao_7d: 85.7, mediana_horas_7d: 20.5, p90_horas_7d: 70 },
  equipe_7d: [
    { nome: '[teste] Bia', papel: 'auditor', aprovados: 10, recusados: 2 },
    { nome: '[teste] Caio', papel: 'gestao', aprovados: 40, recusados: 9 },
  ],
  participantes_por_uf: [
    { uf: 'RJ', total: 300 },
    { uf: null, total: 20 },
    { uf: 'SP', total: 800 },
  ],
  pontos_por_faixa: [
    { de: 0, ate: 99, participantes: 900 },
    { de: 100, ate: null, participantes: 300 },
  ],
  funil: {
    cadastros: 1200,
    com_cupom: 600,
    com_aprovado: 500,
    atingiram_faixa: 20,
    confirmaram_resgate: 10,
    receberam_brinde: 4,
  },
  produtos: [{ sku: 'B1', nome: 'Baly Tradicional', embalagem: 'Lata 473 ml', quantidade: 90, cupons: 40 }],
  horarios: Array.from({ length: 24 }, (_, hora) => ({ hora, cupons: hora === 14 ? 120 : hora })),
  lojas_por_uf: [{ uf: 'SP', cupons: 2500 }],
  documentos: { nfce: 2900, nfe: 100 },
  brindes_por_faixa: [brinde],
  prazos: { em_dia: 3, ate_7_dias: 2, ate_3_dias: 1, atrasados: 1 },
})

const LOGISTICA: SaidaResumoLogistica = saidaResumoLogistica.parse({
  visao: 'logistica',
  atualizado_em: '2026-11-12T15:30:00.000Z',
  noturno_em: null,
  hoje: { resgates_confirmados: 0, resgates_enviados: 0, resgates_entregues: 0 },
  serie: [],
  pedidos: { em_conferencia: 0, aprovado: 0, separado: 0, enviado: 0, entregue: 0 },
  brindes_por_faixa: [],
  prazos: { em_dia: 0, ate_7_dias: 0, ate_3_dias: 0, atrasados: 0 },
})

function comTelas(...telas: string[]) {
  leituras.eu.mockResolvedValue({ ok: true, dados: { telas, papeis: [], nome: '', adm: false } })
}

async function html(resumo: SaidaResumo): Promise<string> {
  leituras.resumo.mockResolvedValue({ ok: true, dados: resumo })
  return renderToStaticMarkup((await Resumo()) as ReactElement)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('tela Resumo', () => {
  test('visão completa: cabeçalho com as duas horas, gráficos com role="img" e tabela para leitor de tela', async () => {
    comTelas('dashboard', 'resumo', 'moderacao')
    const pagina = await html(COMPLETO)
    expect(pagina).toContain('<h1>Resumo</h1>')
    // 15:30 UTC = 12:30 em São Paulo; 06:05 UTC = 03:05.
    expect(pagina).toContain('Atualizado às 12:30')
    expect(pagina).toContain('Dias e distribuições calculados de madrugada (às 03:05)')
    expect(pagina).toContain('role="img" aria-label="Cupons por dia. De 13/10 a 12/11.')
    expect(pagina).toContain('<caption>Cupons por dia</caption>')
    expect(pagina).toContain('<svg viewBox="0 0 100 100" preserveAspectRatio="none"')
    // Fila: o aviso e a barra de "fora do prazo"; a moderação aparece porque está nas telas.
    expect(pagina).toContain('5 cupons estão em análise há mais de 10 dias úteis')
    expect(pagina).toContain('href="/admin/moderacao"')
    expect(pagina).not.toContain('href="/admin/estoque"')
    // UF: as maiores primeiro, e "Sem celular" para a UF nula.
    expect(pagina).toMatch(/Participantes por UF\. SP: 800; RJ: 300; Sem celular: 20\./)
    // Funil sobre os cadastros, com a porcentagem.
    expect(pagina).toContain('Enviaram cupom: 600 · 50%')
    // Estoque negativo em destaque.
    expect(pagina).toContain('Faltam 3 (estoque 8)')
    // Equipe ordenada por decisões.
    expect(pagina.indexOf('[teste] Caio')).toBeLessThan(pagina.indexOf('[teste] Bia'))
    expect(pagina).not.toContain('Sem dados ainda')
    // A madrugada está em dia (9 h antes do instantâneo): sem aviso de atraso.
    expect(pagina).not.toContain('O cálculo da madrugada está atrasado')
    // O que vem da madrugada diz "até ontem", ao lado dos totais "até agora".
    for (const subtitulo of [
      'Até ontem; pelo DDD do celular.',
      'Até ontem; cada etapa sobre os cadastros.',
      'Até ontem; pontos acumulados, nas faixas dos brindes ativos.',
      'Até ontem; embalagens nos cupons aprovados.',
      'Até ontem; cupons enviados por hora do dia (horário de Brasília), nos últimos 30 dias.',
      'Até ontem; cupons aprovados por tipo de documento.',
      'Até ontem; cupons aprovados pela UF da loja.',
    ]) {
      expect(pagina).toContain(subtitulo)
    }
  })

  // S-18 (26/11, P-342): dias únicos no lugar das faixas e a série da campanha inteira.
  test('S-18: a fila em dias úteis e os prazos em dias, um por barra; a série desde o início da campanha', async () => {
    comTelas('dashboard', 'resumo', 'moderacao')
    const pagina = await html({
      ...COMPLETO,
      fila: {
        ...COMPLETO.fila,
        por_dia: [0, 1, 2, 11].map((dias_uteis) => ({ dias_uteis, total: dias_uteis === 2 ? 0 : 3 })),
      },
      prazos_por_dia: [-2, 0, 1, 30].map((dias) => ({ dias, total: 1 })),
    })
    for (const rotulo of ['0 dias úteis', '1 dia útil', '2 dias úteis', '11 dias úteis']) {
      expect(pagina).toContain(`>${rotulo}<`)
    }
    expect(pagina).toContain('Dias úteis: de segunda a sexta, sem contar feriados.')
    expect(pagina).not.toContain('2 a 3 dias úteis')
    for (const rotulo of ['Atrasados há 2 dias', 'Vencem agora', 'Vencem em 1 dia', 'Vencem em 30 dias']) {
      expect(pagina).toContain(`>${rotulo}<`)
    }
    expect(pagina).toContain('Dias corridos, como os 30 dias da postagem.')
    expect(pagina).not.toContain('Vencem em até 3 dias')
    expect(pagina).toContain('Dia a dia desde o início da campanha, e hoje (parcial).')
    expect(pagina).not.toContain('Últimos 30 dias')
  })

  test('S-18: banco sem a migração (sem os dias): as faixas de antes', async () => {
    comTelas('dashboard', 'resumo', 'moderacao')
    const pagina = await html(COMPLETO)
    expect(pagina).toContain('2 a 3 dias úteis')
    expect(pagina).toContain('Vencem em até 3 dias')
    expect(pagina).not.toContain('Dias corridos, como os 30 dias da postagem.')
  })

  test('S-18: a logística vê os prazos por dia', async () => {
    comTelas('resumo')
    const pagina = await html({
      ...LOGISTICA,
      prazos: { em_dia: 1, ate_7_dias: 0, ate_3_dias: 0, atrasados: 1 },
      prazos_por_dia: [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((dias) => ({
        dias,
        total: dias === 10 || dias < 0 ? 1 : 0,
      })),
    })
    expect(pagina).toContain('>Atrasados há 1 dia<')
    expect(pagina).toContain('>Vencem em 10 dias<')
    expect(pagina).toContain('Dia a dia desde o início da campanha, e hoje (parcial).')
  })

  test('S-12 (regulamento vs3): os 10 dias úteis são referência interna, sem citar o regulamento; sem "confirmar"', async () => {
    comTelas('dashboard', 'resumo', 'moderacao')
    const pagina = await html(COMPLETO)
    expect(pagina).toContain('Referência interna de análise: 10 dias úteis do envio.')
    expect(pagina).toContain('5 cupons estão em análise há mais de 10 dias úteis, acima da referência interna.')
    expect(pagina).not.toContain('regulamento 4.3')
    expect(pagina).not.toContain('prazo do regulamento')
    // Sem confirmação do participante: o funil e os indicadores falam de brinde liberado.
    expect(pagina).toContain('Tiveram brinde liberado')
    expect(pagina).toContain('Brindes liberados')
    expect(pagina).not.toContain('Confirmaram o resgate')
    expect(pagina).not.toContain('Resgates confirmados')
  })

  test('tabela para leitor de tela: oculta pelo <div> com a .sr, nunca pela própria <table> (rolagem no celular)', async () => {
    comTelas('resumo')
    const pagina = await html(COMPLETO)
    const sr = px('sr')
    expect(sr).not.toBe('')
    expect(pagina).toContain(`<div class="${sr}"><table><caption>Cupons por dia</caption>`)
    expect(pagina).toContain(`<div class="${sr}"><table><caption>Cupons enviados por hora do dia</caption>`)
    expect(pagina).not.toMatch(new RegExp(`<table[^>]*class="[^"]*${sr}`))
  })

  test('número grande no KPI: curto a partir de 1 milhão, com o completo na dica e para o leitor de tela', async () => {
    comTelas('resumo')
    const pagina = await html({ ...COMPLETO, totais: { ...COMPLETO.totais, pontos_creditados: 18_765_432 } })
    expect(pagina).toContain(
      `<b title="18.765.432" aria-hidden="true">18,8 mi</b><span class="${px('sr')}">18.765.432</span>`,
    )
    expect(pagina).not.toContain('<b>18.765.432</b>')
    // Abaixo de 1 milhão, o inteiro com separador, sem dica.
    expect(pagina).toContain('<b>4.000</b>')
  })

  test('cálculo da madrugada que não é de hoje (em São Paulo): o aviso discreto no cabeçalho', async () => {
    comTelas('resumo')
    const pagina = await html({ ...COMPLETO, noturno_em: '2026-11-10T06:05:00.000Z' })
    // 06:05 UTC do dia 10 = 03:05 em São Paulo; de outro dia, com a data.
    expect(pagina).toContain('Dias e distribuições calculados de madrugada (em 10/11 03:05)')
    expect(pagina).toContain(
      `<span class="${gx('atraso')}">O cálculo da madrugada está atrasado: totais, dias e distribuições podem estar incompletos.</span>`,
    )
  })

  test('visão da logística: só o que é dela; sem dados, os estados vazios e "calculando…"', async () => {
    comTelas('resgates', 'estoque', 'resumo')
    const pagina = await html(LOGISTICA)
    expect(pagina).toContain('Totais, dias e distribuições: calculando…')
    expect(pagina).not.toContain('O cálculo da madrugada está atrasado')
    expect(pagina).toContain('Pedidos por situação')
    expect(pagina).toContain('Nenhum pedido ainda.')
    expect(pagina).toContain('Nenhum pedido esperando postagem.')
    expect(pagina).toContain('Nenhuma faixa de brinde cadastrada.')
    expect(pagina).toContain('Sem dados ainda.')
    expect(pagina).not.toContain('Fila de moderação')
    expect(pagina).not.toContain('Participantes por UF')
  })

  test('sem a tela "resumo": vai para a primeira tela da pessoa, sem ler o resumo', async () => {
    comTelas('moderacao', 'conferencia')
    await expect(Resumo()).rejects.toThrow('redirect /admin/moderacao')
    expect(leituras.resumo).not.toHaveBeenCalled()
  })

  test('erro do serviço: o cabeçalho e o aviso, sem gráfico', async () => {
    comTelas('resumo')
    leituras.resumo.mockResolvedValue({ ok: false, erro: 'erro_interno', mensagem: 'Não foi possível carregar.' })
    const pagina = renderToStaticMarkup((await Resumo()) as ReactElement)
    expect(pagina).toContain('Não foi possível carregar.')
    // O ícone do aviso é SVG; o dos gráficos (viewBox 0–100), não aparece.
    expect(pagina).not.toContain('viewBox="0 0 100 100"')
  })
})
