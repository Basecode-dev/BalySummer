import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { avaliarEnderecoEmParalelo, avaliarResgateDesligado, tamanhoDaCorrida } from './corridas.ts'
import type { RespostaDoEndereco } from './corridas.ts'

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

describe('ataque corridas (S-09): o endereço gravado em paralelo libera o brinde uma vez só', () => {
  const liberou = (n: number): RespostaDoEndereco => ({ ok: true, dados: { brindes_liberados: n } })
  const recusou = (erro: string): RespostaDoEndereco => ({ ok: false, erro })
  const gravado = { status: 'solicitado', solicitados: 1, com_endereco: true }

  test('protegido: uma gravação libera, as outras só atualizam (ou esperam a trava)', () => {
    const respostas = [liberou(1), ...vezes(5, liberou(0)), ...vezes(2, recusou('tente_novamente'))]
    expect(avaliarEnderecoEmParalelo(respostas, gravado)).toBe(true)
  })

  test('dublê sem a trava do perfil: duas gravações liberam o mesmo brinde (dois "solicitado")', () => {
    const respostas = [liberou(1), liberou(1), ...vezes(6, liberou(0))]
    expect(avaliarEnderecoEmParalelo(respostas, { ...gravado, solicitados: 2 })).toBe(false)
  })

  test('brinde que não saiu de aguardando_endereco, ou sem a cifra, reprova', () => {
    const respostas = [liberou(1), ...vezes(7, liberou(0))]
    expect(avaliarEnderecoEmParalelo(respostas, { ...gravado, status: 'aguardando_endereco', solicitados: 0 })).toBe(
      false,
    )
    expect(avaliarEnderecoEmParalelo(respostas, { ...gravado, com_endereco: false })).toBe(false)
  })

  test('nenhuma gravação aceita, ou recusa fora da lista (senha_incorreta), reprova', () => {
    expect(avaliarEnderecoEmParalelo(vezes(8, recusou('tente_novamente')), gravado)).toBe(false)
    expect(avaliarEnderecoEmParalelo([liberou(1), recusou('senha_incorreta')], gravado)).toBe(false)
  })
})
