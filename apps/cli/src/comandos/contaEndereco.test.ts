import { describe, expect, test } from 'vitest'
import { textoDoEnderecoSalvo } from './contaEndereco.ts'

/** `pnpm cli conta endereco definir` (S-09; S-11): o resumo mascarado e as contagens dos brindes. */

const SALVO = {
  resumo: 'Rua T***, 1*** · Centro · São Paulo/SP · CEP 01001-***',
  atualizado_em: '2026-11-13T15:00:00.000Z',
  brindes_liberados: 0,
  brindes_atualizados: 0,
  brindes_com_a_logistica: 0,
}

describe('conta endereco definir: texto legível', () => {
  test('sem brinde confirmado: só o resumo mascarado', () => {
    expect(textoDoEnderecoSalvo(SALVO)).toBe(`Endereço de entrega salvo: ${SALVO.resumo}`)
  })

  test('S-12: o perfil ficou completo e os brindes que esperavam foram liberados para a entrega', () => {
    expect(textoDoEnderecoSalvo({ ...SALVO, brindes_liberados: 2 }).split('\n')).toEqual([
      `Endereço de entrega salvo: ${SALVO.resumo}`,
      '2 brinde(s) liberado(s) para a entrega: o prazo de postagem de 30 dias começa agora.',
    ])
  })

  test('S-11: os brindes em conferência que receberam o endereço novo e os que já estão com a logística', () => {
    expect(textoDoEnderecoSalvo({ ...SALVO, brindes_atualizados: 2, brindes_com_a_logistica: 1 }).split('\n')).toEqual([
      `Endereço de entrega salvo: ${SALVO.resumo}`,
      '2 brinde(s) em conferência receberam o endereço novo.',
      '1 brinde(s) já com a logística seguem com o endereço que já estava no pedido: para corrigir, fale com o ' +
        'atendimento.',
    ])
  })
})
