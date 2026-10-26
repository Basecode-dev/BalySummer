import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { avaliarCorridaDeEstoque, tamanhoDaCorrida } from './corridas.ts'
import type { ContaDepois } from './corridas.ts'

const aceito = { ok: true }
const esgotado = { ok: false, erro: 'esgotado' }
const ganhou: ContaDepois = { saldo: 0, soma: 0, resgates: 1 }
const perdeu: ContaDepois = { saldo: 30, soma: 30, resgates: 0 }

/** 12 personas, 24 pedidos: 10 aceitos, 14 esgotados, 10 ganhadores. */
function protegido() {
  return {
    respostas: [...Array.from({ length: 10 }, () => aceito), ...Array.from({ length: 14 }, () => esgotado)],
    gravado: { reservado: 10, resgates: 10 },
    contas: [...Array.from({ length: 10 }, () => ganhou), perdeu, perdeu],
  }
}

describe('ataque corridas (plano v3 §6, item 12; P-106): resgates simultâneos pelos serviços', () => {
  test('protegido: 10 resgates, estoque fechado, saldo de cada um igual ao livro-razão', () => {
    const { respostas, gravado, contas } = protegido()
    expect(avaliarCorridaDeEstoque(respostas, gravado, contas)).toBe(true)
  })

  test('dublê sem a trava do estoque: 11 aceitos e 11 gravados', () => {
    const { respostas, contas } = protegido()
    const vendido = [...respostas.slice(0, 10), aceito, ...respostas.slice(11)]
    expect(avaliarCorridaDeEstoque(vendido, { reservado: 11, resgates: 11 }, [...contas, ganhou])).toBe(false)
  })

  test('dublê sem a trava do saldo: uma persona com 2 resgates e saldo negativo', () => {
    const { respostas, gravado, contas } = protegido()
    const duas: ContaDepois = { saldo: -30, soma: -30, resgates: 2 }
    expect(avaliarCorridaDeEstoque(respostas, gravado, [duas, ...contas.slice(1)])).toBe(false)
  })

  test('saldo guardado diferente da soma do livro-razão reprova', () => {
    const { respostas, gravado, contas } = protegido()
    expect(avaliarCorridaDeEstoque(respostas, gravado, [{ saldo: 30, soma: 0, resgates: 1 }, ...contas.slice(1)])).toBe(
      false,
    )
  })

  test('recusa com código inesperado (erro interno) reprova', () => {
    const { respostas, gravado, contas } = protegido()
    const comErro = [...respostas.slice(0, 23), { ok: false, erro: 'erro_interno' }]
    expect(avaliarCorridaDeEstoque(comErro, gravado, contas)).toBe(false)
  })

  test('sob carga (CI, execução 40296906400): Auth local sobrecarregado e lock_timeout são recusas legítimas', () => {
    const vezes = <T>(n: number, item: T): T[] => Array.from({ length: n }, () => item)
    const respostas = [
      ...vezes(10, aceito),
      ...vezes(110, esgotado),
      ...vezes(74, { ok: false, erro: 'servico_pausado' }),
      ...vezes(4, { ok: false, erro: 'saldo_insuficiente' }),
      ...vezes(2, { ok: false, erro: 'tente_novamente' }),
    ]
    const contas = [...vezes(10, ganhou), ...vezes(40, perdeu)]
    expect(avaliarCorridaDeEstoque(respostas, { reservado: 10, resgates: 10 }, contas)).toBe(true)
    const comLimite = [...respostas.slice(0, 199), { ok: false, erro: 'limite_excedido' }]
    expect(avaliarCorridaDeEstoque(comLimite, { reservado: 10, resgates: 10 }, contas)).toBe(true)
  })

  test('menos de 10 aceitos (a sobrecarga não deixou chegar ao estoque) reprova: o teste não provou nada', () => {
    const { contas } = protegido()
    const nove = [
      ...Array.from({ length: 9 }, () => aceito),
      ...Array.from({ length: 15 }, () => ({ ok: false, erro: 'servico_pausado' })),
    ]
    const contasNove = [...contas.slice(0, 9), perdeu, perdeu, perdeu]
    expect(avaliarCorridaDeEstoque(nove, { reservado: 9, resgates: 9 }, contasNove)).toBe(false)
  })

  test('código de recusa fora da lista (ex.: sem_permissao) reprova', () => {
    const { respostas, gravado, contas } = protegido()
    const estranho = [...respostas.slice(0, 23), { ok: false, erro: 'sem_permissao' }]
    expect(avaliarCorridaDeEstoque(estranho, gravado, contas)).toBe(false)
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
