import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { avaliarConfirmacaoEmParalelo, avaliarResgateDesligado, tamanhoDaCorrida } from './corridas.ts'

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

describe('ataque corridas (resgate_confirmado): a confirmação em paralelo vale uma vez só', () => {
  const confirmou = { ok: true }
  const recusou = (erro: string) => ({ ok: false, erro })
  const gravado = { status: 'solicitado', solicitados: 1, com_endereco: true, nos_emails: 1 }

  test('protegido: uma confirmação aceita, as outras já confirmadas (ou esperando a trava)', () => {
    const respostas = [
      confirmou,
      ...vezes(5, recusou('resgate_ja_confirmado')),
      ...vezes(2, recusou('tente_novamente')),
    ]
    expect(avaliarConfirmacaoEmParalelo(respostas, gravado)).toBe(true)
  })

  test('dublê sem as travas: duas confirmações aceitas (dois "solicitado", dois e-mails)', () => {
    const respostas = [confirmou, confirmou, ...vezes(6, recusou('resgate_ja_confirmado'))]
    expect(avaliarConfirmacaoEmParalelo(respostas, { ...gravado, solicitados: 2, nos_emails: 2 })).toBe(false)
  })

  test('brinde que não saiu de disponivel, sem a cifra ou fora da fila de e-mails reprova', () => {
    const respostas = [confirmou, ...vezes(7, recusou('resgate_ja_confirmado'))]
    expect(avaliarConfirmacaoEmParalelo(respostas, { ...gravado, status: 'disponivel', solicitados: 0 })).toBe(false)
    expect(avaliarConfirmacaoEmParalelo(respostas, { ...gravado, com_endereco: false })).toBe(false)
    expect(avaliarConfirmacaoEmParalelo(respostas, { ...gravado, nos_emails: 0 })).toBe(false)
  })

  test('nenhuma confirmação aceita, ou recusa fora da lista (senha_incorreta), reprova', () => {
    expect(avaliarConfirmacaoEmParalelo(vezes(8, recusou('tente_novamente')), gravado)).toBe(false)
    expect(avaliarConfirmacaoEmParalelo([confirmou, recusou('senha_incorreta')], gravado)).toBe(false)
  })
})
