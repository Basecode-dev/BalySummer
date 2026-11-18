import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { avaliarLiberacaoEmParalelo, avaliarResgateDesligado, celularDaCorrida, tamanhoDaCorrida } from './corridas.ts'

const desativado = { ok: false, erro: 'resgate_desativado' }
const vezes = <T>(n: number, item: T): T[] => Array.from({ length: n }, () => item)

describe('ataque corridas (plano v3 §6, item 12; S-09): o pedido de resgate desligado', () => {
  test('protegido: todos os pedidos voltam resgate_desativado e nada é gravado', () => {
    expect(avaliarResgateDesligado(vezes(24, desativado), { resgates: 0, debitos: 0 })).toBe(true)
  })

  test('dublê com o pedido ainda ligado: um aceito, um resgate e um débito gravados', () => {
    const respostas = [{ ok: true }, ...vezes(23, desativado)]
    expect(avaliarResgateDesligado(respostas, { resgates: 1, debitos: 1 })).toBe(false)
  })

  test('nenhum aceito, mas um resgate ou um débito gravado por fora reprova', () => {
    expect(avaliarResgateDesligado(vezes(24, desativado), { resgates: 1, debitos: 0 })).toBe(false)
    expect(avaliarResgateDesligado(vezes(24, desativado), { resgates: 0, debitos: 1 })).toBe(false)
  })

  test('sob carga: lock_timeout e banco sobrecarregado são recusas legítimas, mas só eles não provam nada', () => {
    const mistura = [...vezes(20, desativado), ...vezes(3, { ok: false, erro: 'servico_pausado' })]
    expect(
      avaliarResgateDesligado([...mistura, { ok: false, erro: 'tente_novamente' }], { resgates: 0, debitos: 0 }),
    ).toBe(true)
    expect(
      avaliarResgateDesligado(vezes(24, { ok: false, erro: 'servico_pausado' }), { resgates: 0, debitos: 0 }),
    ).toBe(false)
  })

  test('código de recusa fora da lista (ex.: erro_interno, saldo_insuficiente) reprova', () => {
    for (const erro of ['erro_interno', 'saldo_insuficiente', 'esgotado']) {
      expect(
        avaliarResgateDesligado([...vezes(23, desativado), { ok: false, erro }], { resgates: 0, debitos: 0 }),
      ).toBe(false)
    }
  })

  test('tamanho: 24 no dev (2 por persona), 200 no modo local (4 por persona), ou o da variável', () => {
    expect(tamanhoDaCorrida({})).toEqual({ pedidos: 24, porPersona: 2 })
    expect(tamanhoDaCorrida({ BALY_MODO: 'local' })).toEqual({ pedidos: 200, porPersona: 4 })
    expect(tamanhoDaCorrida({ BALY_CORRIDA_PEDIDOS: '60' })).toEqual({ pedidos: 60, porPersona: 2 })
    for (const ruim of ['10', '401', '2.5', 'muitos']) {
      expect(() => tamanhoDaCorrida({ BALY_CORRIDA_PEDIDOS: ruim })).toThrow(ErroDeUso)
    }
  })
})

describe('ataque corridas (S-12): o endereço e o celular gravados em paralelo liberam o brinde uma vez só', () => {
  const gravou = { ok: true }
  const recusou = (erro: string) => ({ ok: false, erro })
  const aguardando = { status: 'disponivel' }
  const gravado = { status: 'solicitado', com_endereco: true, com_celular: true, solicitados: 1, nos_emails: 0 }

  test('protegido: um liberado no total, as gravações aceitas (ou esperando a trava), o brinde solicitado sem e-mail', () => {
    const endereco = [gravou, gravou, recusou('tente_novamente'), gravou]
    const celular = vezes(4, gravou)
    expect(avaliarLiberacaoEmParalelo(endereco, celular, 1, aguardando, gravado)).toBe(true)
  })

  test('dublê sem a trava do perfil: dois liberados (dois "solicitado") ou nenhum (cada um viu o perfil incompleto)', () => {
    const todas = vezes(4, gravou)
    expect(avaliarLiberacaoEmParalelo(todas, todas, 2, aguardando, { ...gravado, solicitados: 2 })).toBe(false)
    expect(avaliarLiberacaoEmParalelo(todas, todas, 0, aguardando, { ...gravado, status: 'disponivel' })).toBe(false)
  })

  test('o brinde já liberado antes da corrida, sem a cópia do celular ou com e-mail na fila reprova', () => {
    const todas = vezes(4, gravou)
    expect(avaliarLiberacaoEmParalelo(todas, todas, 1, { status: 'solicitado' }, gravado)).toBe(false)
    expect(avaliarLiberacaoEmParalelo(todas, todas, 1, aguardando, { ...gravado, com_celular: false })).toBe(false)
    expect(avaliarLiberacaoEmParalelo(todas, todas, 1, aguardando, { ...gravado, nos_emails: 1 })).toBe(false)
  })

  test('sem nenhuma gravação aceita de um dos dois, ou recusa fora da lista (senha_incorreta), reprova', () => {
    const todas = vezes(4, gravou)
    expect(avaliarLiberacaoEmParalelo(vezes(4, recusou('tente_novamente')), todas, 1, aguardando, gravado)).toBe(false)
    expect(avaliarLiberacaoEmParalelo(todas, [gravou, recusou('senha_incorreta')], 1, aguardando, gravado)).toBe(false)
  })

  test('cada gravação do celular leva um celular sintético diferente, válido (DDD 11, 9 dígitos)', () => {
    const celulares = [0, 1, 2, 3].map(celularDaCorrida)
    expect(new Set(celulares).size).toBe(4)
    for (const c of celulares) expect(c).toMatch(/^119\d{8}$/)
  })
})
