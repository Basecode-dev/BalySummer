import { describe, expect, test } from 'vitest'
import { completarChave, gerarChave, sorteioComSemente } from '@baly/core/nfce/sintetico'
import { documentoDaChave, formatarChave, normalizarDigitada, prevalidarChave } from './chave.ts'

const sorteio = sorteioComSemente(7)
const NFCE = gerarChave({ sorteio })
const NFE = gerarChave({ sorteio, modelo: '55' })

describe('chave digitada (K2: alfanumérica, maiúsculas, de 4 em 4)', () => {
  test('tira espaços e pontuação, passa letras para maiúsculas e corta em 44', () => {
    expect(normalizarDigitada('35 26-11ab.cd')).toBe('352611ABCD')
    expect(normalizarDigitada(`${NFCE}9999`)).toBe(NFCE)
  })

  test('não troca caractere fora do ASCII por letra', () => {
    expect(normalizarDigitada('ı35')).toBe('35')
  })

  test('mostra em grupos de 4', () => {
    expect(formatarChave('35261112ABCD')).toBe('3526 1112 ABCD')
    expect(formatarChave('352')).toBe('352')
  })
})

describe('pré-validação (a mesma regra do banco, sem período)', () => {
  test('NFC-e e NF-e sintéticas válidas passam', () => {
    expect(prevalidarChave(NFCE)).toBeNull()
    expect(prevalidarChave(NFE)).toBeNull()
  })

  test('curta → chave_formato; DV trocado → chave_dv', () => {
    expect(prevalidarChave(NFCE.slice(0, 40))).toBe('chave_formato')
    const dvErrado = NFCE.slice(0, 43) + String((Number(NFCE.charAt(43)) + 1) % 10)
    expect(prevalidarChave(dvErrado)).toBe('chave_dv')
  })

  test('modelo que não é 55 nem 65 → chave_modelo', () => {
    expect(prevalidarChave(completarChave(`${NFCE.slice(0, 20)}59${NFCE.slice(22, 43)}`))).toBe('chave_modelo')
  })

  test('o tipo do documento sai da própria chave', () => {
    expect(documentoDaChave(NFCE)).toBe('nfce')
    expect(documentoDaChave(NFE)).toBe('nfe')
    expect(documentoDaChave('123')).toBeNull()
  })
})
