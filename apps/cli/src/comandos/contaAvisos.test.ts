import { describe, expect, test } from 'vitest'
import { linhaDoAviso } from './contaAvisos.ts'

/** `avisos listar` pela CLI: S-23, o aviso de recusa com o cupom mostra como abrir a tela dele ("Ver mais"). */

const base = {
  id: 7,
  tipo: 'cupom_reprovado',
  titulo: 'Cupom reprovado',
  texto: 'O cupom C-12 não foi aprovado na análise.',
  lida: false,
  em: '2026-11-27T13:00:00.000Z',
  link: null,
  cupom: 'C-12',
}

describe('avisos listar: uma linha por aviso', () => {
  test('S-23: com o cupom, o comando da tela do cupom', () => {
    expect(linhaDoAviso(base)).toBe(
      '• #7 2026-11-27T13:00:00.000Z Cupom reprovado: O cupom C-12 não foi aprovado na análise. ' +
        '(Ver mais: cupom ver --protocolo C-12)',
    )
  })

  test('sem cupom (e lido), a linha de sempre', () => {
    expect(
      linhaDoAviso({ ...base, tipo: 'conta', titulo: 'Senha alterada', texto: 'x', lida: true, cupom: null }),
    ).toBe('  #7 2026-11-27T13:00:00.000Z Senha alterada: x')
  })
})
