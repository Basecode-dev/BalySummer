import { describe, expect, test } from 'vitest'
import { contemCpf, cpfValido, dvsDoCpf, gerarCpf, mascararCpf } from './cpf.ts'

describe('dvsDoCpf', () => {
  test('calcula os dígitos verificadores do exemplo clássico', () => {
    expect(dvsDoCpf('111444777')).toBe('35')
  })

  test('verificador com resto 10 vira 0', () => {
    // 123456789: soma ponderada 210, e 2100 mod 11 = 10, então o 1º verificador é 0.
    expect(dvsDoCpf('123456789')).toBe('09')
  })

  test('recusa base que não tem 9 dígitos', () => {
    expect(() => dvsDoCpf('12345678')).toThrow()
    expect(() => dvsDoCpf('12345678a')).toThrow()
  })
})

describe('cpfValido', () => {
  test('aceita CPF com os verificadores certos', () => {
    expect(cpfValido('11144477735')).toBe(true)
  })

  test.each([
    ['verificador errado', '11144477736'],
    ['todos os dígitos iguais', '00000000000'],
    ['todos iguais (outro dígito)', '99999999999'],
    ['curto', '1114447773'],
    ['com pontuação', '111.444.777-35'],
    ['com letra', '1114447773a'],
  ])('recusa %s', (_, cpf) => {
    expect(cpfValido(cpf)).toBe(false)
  })
})

describe('gerarCpf', () => {
  test('gera CPFs válidos, só com dígitos, e diferentes entre si', () => {
    const gerados = Array.from({ length: 500 }, () => gerarCpf())
    for (const cpf of gerados) {
      expect(cpf).toMatch(/^\d{11}$/)
      expect(cpfValido(cpf)).toBe(true)
    }
    expect(new Set(gerados).size).toBeGreaterThan(495)
  })

  test('sorteia de novo quando a base dá todos os dígitos iguais', () => {
    // As 9 primeiras chamadas formam 000000000 (inválido: 00000000000); as 9 seguintes, 123456789.
    const sequencia = [...Array<number>(9).fill(0), 1, 2, 3, 4, 5, 6, 7, 8, 9]
    let i = 0
    const sortear = () => {
      const digito = sequencia[i++]
      if (digito === undefined) throw new Error('sorteou mais do que o esperado')
      return digito
    }
    const cpf = gerarCpf(sortear)
    expect(cpf).toBe('12345678909')
    expect(cpfValido(cpf)).toBe(true)
  })

  test('desiste em vez de sortear para sempre com uma fonte que só dá bases inválidas', () => {
    expect(() => gerarCpf(() => 7)).toThrow('não foi possível sortear um CPF válido')
  })
})

describe('mascararCpf e contemCpf', () => {
  test('máscara do contrato das telas: só os dígitos do meio', () => {
    expect(mascararCpf('11144477735')).toBe('***.444.777-**')
    expect(mascararCpf('111.444.777-35')).toBe('***.444.777-**')
    expect(mascararCpf('123')).toBe('***.***.***-**')
  })

  test('acha o CPF completo, com ou sem pontuação, e não acha o mascarado', () => {
    expect(contemCpf('cpf 11144477735 no texto')).toBe(true)
    expect(contemCpf('cpf 111.444.777-35 no texto')).toBe(true)
    expect(contemCpf(mascararCpf('11144477735'))).toBe(false)
    expect(contemCpf('protocolo 123456789012')).toBe(false)
  })

  test('UUID cujo último bloco é letra + 11 dígitos (mesmo um CPF válido) não acusa: a borda não aceita letra', () => {
    expect(contemCpf('aparelho 7d3c2b1a-0000-4000-8000-a11144477735')).toBe(false)
    expect(contemCpf(JSON.stringify({ aparelho: '7d3c2b1a-0000-4000-8000-f12345678909' }))).toBe(false)
    expect(contemCpf('x11144477735y')).toBe(false)
  })

  test('CPF válido, com e sem pontuação, dentro de texto e de JSON, continua acusando (mesmo depois de um falso)', () => {
    for (const cpf of ['11144477735', '111.444.777-35', '529.982.247-25']) {
      expect(contemCpf(`o cpf ${cpf} vazou`)).toBe(true)
      expect(contemCpf(JSON.stringify({ dados: { cpf } }))).toBe(true)
    }
    expect(contemCpf('id a11144477735 e o cpf 52998224725')).toBe(true)
    expect(contemCpf('protocolo 12345678900 e o cpf 111.444.777-35')).toBe(true)
  })

  test('11 dígitos com verificador inválido (ou todos iguais) não acusam', () => {
    expect(contemCpf('pedido 12345678900')).toBe(false)
    expect(contemCpf('123.456.789-00')).toBe(false)
    expect(contemCpf(JSON.stringify({ n: '00000000000' }))).toBe(false)
  })
})
