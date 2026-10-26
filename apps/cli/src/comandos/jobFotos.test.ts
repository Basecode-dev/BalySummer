import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { lerOpcoesDaLimpeza, textoDaLimpeza } from './jobFotos.ts'

describe('job limpar-fotos (P-061): opções e saída', () => {
  test('exige exatamente um de --ensaiar ou --confirmar', () => {
    expect(() => lerOpcoesDaLimpeza([])).toThrow(ErroDeUso)
    expect(() => lerOpcoesDaLimpeza(['--ensaiar', '--confirmar'])).toThrow(ErroDeUso)
    expect(lerOpcoesDaLimpeza(['--ensaiar'])).toEqual({ ensaiar: true, limite: 100, json: false })
    expect(lerOpcoesDaLimpeza(['--confirmar', '--limite', '20', '--json'])).toEqual({
      ensaiar: false,
      limite: 20,
      json: true,
    })
  })

  test('--limite inteiro de 1 a 1000', () => {
    for (const limite of ['0', '1001', '2.5', 'abc', '']) {
      expect(() => lerOpcoesDaLimpeza(['--ensaiar', '--limite', limite])).toThrow(ErroDeUso)
    }
    // `-3` parece uma opção: o próprio parseArgs recusa (o main.ts mostra "Opção inválida").
    expect(() => lerOpcoesDaLimpeza(['--ensaiar', '--limite', '-3'])).toThrow()
  })

  test('o texto tem só números e motivos (nada de caminho, bucket ou URL)', () => {
    const base = {
      encontrados: 4,
      por_motivo: { original_processado: 1, original_vencido: 2, foto_orfa: 1 },
      ignorados: 1,
      apagados: 0,
      falhas: 0,
      marcados: 0,
      nao_marcados: 0,
    }
    const ensaio = textoDaLimpeza({ ...base, ensaio: true })
    expect(ensaio).toContain('Ensaio: 4 arquivos seriam apagados')
    expect(ensaio).toContain('Nenhum foi apagado')
    const real = textoDaLimpeza({ ...base, ensaio: false, apagados: 3, falhas: 1, marcados: 2, nao_marcados: 1 })
    expect(real).toContain('Apagados 3 de 4')
    expect(real).toContain('falhas 1')
    expect(real).toContain('sem marca 1')
    for (const texto of [ensaio, real]) {
      expect(texto).not.toMatch(/\.jpg|cupons|http|\//)
    }
  })
})
