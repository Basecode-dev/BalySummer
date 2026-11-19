import { describe, expect, it } from 'vitest'
import {
  calcularCorrecao,
  chaveEmGrupos,
  correcaoEnviavel,
  decisoesPermitidas,
  diaBr,
  diasForaDoPeriodo,
  enderecoDoCupom,
  linkSeguro,
  motivoSugerido,
  nivelRisco,
  ordemValida,
  paginaDaDecisao,
  sinalValido,
} from './regras.ts'
import type { SituacaoDaDecisao } from './regras.ts'

const base: SituacaoDaDecisao = {
  pagina: null,
  obrigatoria: false,
  contaSinalizada: false,
  fotoVista: true,
  reservaValendo: true,
}

describe('nivelRisco (contrato §1.3)', () => {
  it('baixo abaixo de 30, médio de 30 a 39, alto de 40', () => {
    expect([0, 29, 30, 39, 40, 100].map(nivelRisco)).toEqual(['baixo', 'baixo', 'medio', 'medio', 'alto', 'alto'])
  })
})

describe('decisoesPermitidas (tabela do guia §6.12, M8)', () => {
  it('sem resultado e página não obrigatória: tudo', () => {
    expect(decisoesPermitidas(base)).toEqual({ aprovar: true, corrigir: true, reprovar: true, liberar: true })
  })

  it('sem resultado e página obrigatória: não aprova nem corrige', () => {
    expect(decisoesPermitidas({ ...base, obrigatoria: true })).toEqual({
      aprovar: false,
      corrigir: false,
      reprovar: true,
      liberar: true,
    })
  })

  it('confere: tudo, mesmo obrigatória', () => {
    expect(decisoesPermitidas({ ...base, obrigatoria: true, pagina: 'confere' })).toEqual({
      aprovar: true,
      corrigir: true,
      reprovar: true,
      liberar: true,
    })
  })

  it('diverge: só reprovar (diverge sempre impede aprovar)', () => {
    expect(decisoesPermitidas({ ...base, pagina: 'diverge' })).toEqual({
      aprovar: false,
      corrigir: false,
      reprovar: true,
      liberar: false,
    })
  })

  it('não consegui: só liberar (adiar)', () => {
    expect(decisoesPermitidas({ ...base, pagina: 'nao_consegui' })).toEqual({
      aprovar: false,
      corrigir: false,
      reprovar: false,
      liberar: true,
    })
  })

  it('foto ainda não carregada: só liberar', () => {
    expect(decisoesPermitidas({ ...base, fotoVista: false })).toEqual({
      aprovar: false,
      corrigir: false,
      reprovar: false,
      liberar: true,
    })
  })

  it('conta sinalizada: nunca aprova, mesmo com confere', () => {
    const p = decisoesPermitidas({ ...base, contaSinalizada: true, pagina: 'confere' })
    expect(p.aprovar).toBe(false)
    expect(p.corrigir).toBe(false)
    expect(p.reprovar).toBe(true)
  })

  it('reserva vencida: nada', () => {
    expect(decisoesPermitidas({ ...base, reservaValendo: false })).toEqual({
      aprovar: false,
      corrigir: false,
      reprovar: false,
      liberar: false,
    })
  })
})

describe('paginaDaDecisao (§4.5: só o par que o serviço aceita)', () => {
  it('confere só com aprovar e corrigir; diverge só com reprovar; não consegui só com liberar', () => {
    expect(paginaDaDecisao('aprovar', 'confere')).toBe('confere')
    expect(paginaDaDecisao('corrigir', 'confere')).toBe('confere')
    expect(paginaDaDecisao('reprovar', 'diverge')).toBe('diverge')
    expect(paginaDaDecisao('liberar', 'nao_consegui')).toBe('nao_consegui')
  })

  it('qualquer outro par não manda página', () => {
    expect(paginaDaDecisao('aprovar', 'diverge')).toBeUndefined()
    expect(paginaDaDecisao('reprovar', 'confere')).toBeUndefined()
    expect(paginaDaDecisao('liberar', 'confere')).toBeUndefined()
    expect(paginaDaDecisao('aprovar', null)).toBeUndefined()
  })
})

describe('calcularCorrecao (M10: só para menos)', () => {
  const itens = [
    { sku: 'trad-2l', qtd: 2, pontos_unit: 3 },
    { sku: 'trad-473', qtd: 6, pontos_unit: 2 },
  ]

  it('sem mudança: total declarado, nada diminuiu, não enviável', () => {
    const c = calcularCorrecao(itens, {})
    expect(c.total).toBe(18)
    expect(c.diminuiu).toBe(false)
    expect(c.itens).toEqual([
      { sku: 'trad-2l', qtd_aprovada: 2 },
      { sku: 'trad-473', qtd_aprovada: 6 },
    ])
    expect(correcaoEnviavel(c)).toBe(false)
  })

  it('diminuir um item: total novo e enviável', () => {
    const c = calcularCorrecao(itens, { 'trad-473': 4 })
    expect(c.total).toBe(14)
    expect(c.diminuiu).toBe(true)
    expect(correcaoEnviavel(c)).toBe(true)
  })

  it('zerar tudo não é enviável (zero = reprovar)', () => {
    const c = calcularCorrecao(itens, { 'trad-2l': 0, 'trad-473': 0 })
    expect(c.total).toBe(0)
    expect(correcaoEnviavel(c)).toBe(false)
  })

  it('valor acima do declarado é inválido e nunca sobe', () => {
    const c = calcularCorrecao(itens, { 'trad-2l': 5 })
    expect(c.invalida).toBe(true)
    expect(c.itens[0]).toEqual({ sku: 'trad-2l', qtd_aprovada: 2 })
    expect(correcaoEnviavel(c)).toBe(false)
  })
})

describe('motivoSugerido (M11)', () => {
  const motivos = [
    { id: 1, permite_reenvio: false, sinaliza_conta: false },
    { id: 2, permite_reenvio: true, sinaliza_conta: false },
    { id: 3, permite_reenvio: false, sinaliza_conta: true },
  ]

  it('risco alto: o primeiro que sinaliza a conta', () => {
    expect(motivoSugerido(motivos, 45)).toBe(3)
  })

  it('risco baixo: o primeiro que permite reenvio', () => {
    expect(motivoSugerido(motivos, 10)).toBe(2)
  })

  it('sem preferido: o primeiro; sem motivos: nulo', () => {
    expect(motivoSugerido([{ id: 9, permite_reenvio: false, sinaliza_conta: false }], 50)).toBe(9)
    expect(motivoSugerido([], 50)).toBeNull()
  })
})

describe('diasForaDoPeriodo (a chave só traz o mês)', () => {
  const inicio = '2026-11-05'
  const fim = '2027-02-28'

  it('nota de 11/2026: de 01/11 a 04/11/2026 estão fora', () => {
    expect(diasForaDoPeriodo('11/2026', inicio, fim)).toEqual({ de: '01/11/2026', ate: '04/11/2026' })
  })

  it('meses do meio e fevereiro inteiro: nada a avisar', () => {
    expect(diasForaDoPeriodo('12/2026', inicio, fim)).toBeNull()
    expect(diasForaDoPeriodo('02/2027', inicio, fim)).toBeNull()
  })

  it('fim no meio do mês: os dias depois do fim', () => {
    expect(diasForaDoPeriodo('02/2027', inicio, '2027-02-20')).toEqual({ de: '21/02/2027', ate: '28/02/2027' })
  })

  it('mês inteiro fora do período (nota antiga): o mês todo', () => {
    expect(diasForaDoPeriodo('10/2026', inicio, fim)).toEqual({ de: '01/10/2026', ate: '31/10/2026' })
    expect(diasForaDoPeriodo('03/2027', inicio, fim)).toEqual({ de: '01/03/2027', ate: '31/03/2027' })
  })

  it('formato inesperado: nulo', () => {
    expect(diasForaDoPeriodo('2026-11', inicio, fim)).toBeNull()
    expect(diasForaDoPeriodo('11/2026', 'ontem', fim)).toBeNull()
  })

  it('diaBr', () => {
    expect(diaBr('2026-11-05')).toBe('05/11/2026')
    expect(diaBr('x')).toBe('')
  })
})

describe('chave e link', () => {
  it('chave em grupos de 4', () => {
    expect(chaveEmGrupos('42261012345678000190650010000123451000123456')).toBe(
      '4226 1012 3456 7800 0190 6500 1000 0123 4510 0012 3456',
    )
  })

  it('só https vira link', () => {
    expect(linkSeguro('https://sat.sef.sc.gov.br/nfce/consulta')).toBe('https://sat.sef.sc.gov.br/nfce/consulta')
    expect(linkSeguro('http://exemplo.gov.br')).toBeNull()
    expect(linkSeguro('javascript:alert(1)')).toBeNull()
    expect(linkSeguro('não é url')).toBeNull()
    expect(linkSeguro(null)).toBeNull()
  })

  it('sinal do filtro só da lista do contrato', () => {
    expect(sinalValido('foto_repetida')).toBe(true)
    expect(sinalValido('qualquer')).toBe(false)
    expect(sinalValido(['foto_repetida'])).toBe(false)
  })
})

// P-324 (19/11, retorno da Baly): quem pegou pelo "Pegar o mais antigo" segue na ordem de idade depois de cada decisão.
describe('ordem da fila e endereço do cupom', () => {
  it('só "antigo" vira a ordem por idade; o resto (ausente, inventado, lista) é o sorteio por risco', () => {
    expect(ordemValida('antigo')).toBe('antigo')
    for (const v of [undefined, '', 'risco', 'ANTIGO', 'mais_antigo', ['antigo'], 1])
      expect(ordemValida(v)).toBe('risco')
  })

  it('o endereço leva o sinal e a ordem só quando há; a ordem por risco não aparece', () => {
    expect(enderecoDoCupom(42, '', 'risco')).toBe('/admin/moderacao/42')
    expect(enderecoDoCupom(42, 'conta_nova', 'risco')).toBe('/admin/moderacao/42?sinal=conta_nova')
    expect(enderecoDoCupom(42, '', 'antigo')).toBe('/admin/moderacao/42?ordem=antigo')
    expect(enderecoDoCupom(42, 'conta_nova', 'antigo')).toBe('/admin/moderacao/42?sinal=conta_nova&ordem=antigo')
  })
})
