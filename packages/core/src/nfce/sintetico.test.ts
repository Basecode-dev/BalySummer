import { describe, expect, test } from 'vitest'
import { cnpjValido, dvChave, hojeEmSaoPaulo, validarChave } from './chave.ts'
import {
  completarChave,
  completarCnpj,
  gerarChave,
  gerarCnpj,
  gerarQr,
  sorteioComSemente,
  ENDERECO_QR_SINTETICO,
} from './sintetico.ts'

const PERIODO = { inicio: '2026-10-01', fim: '2027-02-28', hoje: '2026-11-15' }

describe('sorteioComSemente', () => {
  test('a mesma semente dá a mesma sequência, sempre em [0, 1)', () => {
    const a = sorteioComSemente(7)
    const b = sorteioComSemente(7)
    const sa = Array.from({ length: 50 }, a)
    expect(Array.from({ length: 50 }, b)).toEqual(sa)
    for (const x of sa) expect(x >= 0 && x < 1).toBe(true)
    expect(Array.from({ length: 50 }, sorteioComSemente(8))).not.toEqual(sa)
  })
})

describe('gerarCnpj', () => {
  test('alfanumérico (padrão): letras na base, DV correto', () => {
    const sorteio = sorteioComSemente(1)
    for (let i = 0; i < 200; i++) {
      const cnpj = gerarCnpj({ sorteio })
      expect(cnpj).toMatch(/^[0-9A-Z]{12}[0-9]{2}$/)
      expect(cnpj.slice(0, 12)).toMatch(/[A-Z]/)
      expect(cnpjValido(cnpj)).toBe(true)
    }
  })

  test('numérico: só dígitos, DV correto', () => {
    const sorteio = sorteioComSemente(2)
    for (let i = 0; i < 200; i++) {
      const cnpj = gerarCnpj({ alfanumerico: false, sorteio })
      expect(cnpj).toMatch(/^[0-9]{14}$/)
      expect(cnpjValido(cnpj)).toBe(true)
    }
  })

  test('completarCnpj acrescenta os 2 DVs (exemplo da Receita)', () => {
    expect(completarCnpj('12ABC34501DE')).toBe('12ABC34501DE35')
    expect(() => completarCnpj('12ABC34501D')).toThrow(TypeError)
    expect(() => completarCnpj('12abc34501de')).toThrow(TypeError)
  })
})

describe('gerarChave', () => {
  test('chave válida com CNPJ alfanumérico sintético e DV correto', () => {
    const sorteio = sorteioComSemente(3)
    const vistas = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const chave = gerarChave({ aamm: '2611', sorteio })
      expect(validarChave(chave, PERIODO)).toBeNull()
      expect(chave.slice(6, 18)).toMatch(/[A-Z]/)
      vistas.add(chave)
    }
    expect(vistas.size).toBe(300)
  })

  test('chave numérica quando pedido', () => {
    const chave = gerarChave({ aamm: '2611', cnpj: gerarCnpj({ alfanumerico: false, sorteio: sorteioComSemente(4) }) })
    expect(chave).toMatch(/^[0-9]{44}$/)
    expect(validarChave(chave, PERIODO)).toBeNull()
  })

  test('sem aamm, usa o mês corrente de São Paulo (nunca futuro)', () => {
    const hoje = hojeEmSaoPaulo()
    const chave = gerarChave()
    expect(chave.slice(2, 6)).toBe(hoje.slice(2, 4) + hoje.slice(5, 7))
    expect(validarChave(chave, { inicio: hoje, fim: hoje, hoje })).toBeNull()
  })

  test('monta cada campo na posição da S-03 e calcula o DV', () => {
    const chave = gerarChave({
      codigoUf: '33',
      aamm: '2612',
      cnpj: '12ABC34501DE35',
      modelo: '65',
      serie: '002',
      numero: '000000077',
      tpEmis: '9',
      codigo: '87654321',
    })
    expect(chave.slice(0, 43)).toBe(
      ['33', '2612', '12ABC34501DE35', '65', '002', '000000077', '9', '87654321'].join(''),
    )
    expect(chave.slice(43)).toBe(String(dvChave(chave.slice(0, 43))))
  })

  test('aceita campos inválidos de propósito (para vetores e ataques), sempre com o DV certo', () => {
    const chave = gerarChave({ codigoUf: '99', tpEmis: '2', numero: '000000000', cnpj: '00000000000000', aamm: '2613' })
    expect(chave.slice(43)).toBe(String(dvChave(chave.slice(0, 43))))
    expect(validarChave(chave, PERIODO)).toBe('chave_uf')
  })

  test.each([
    ['UF com 1 dígito', { codigoUf: '3' }],
    ['AAMM com letra', { aamm: '26A1' }],
    ['CNPJ curto', { cnpj: '12ABC' }],
    ['CNPJ com minúscula', { cnpj: '12abc34501de35' }],
    ['série com 4 dígitos', { serie: '0001' }],
    ['número com letra', { numero: '00000000A' }],
    ['tpEmis com 2 dígitos', { tpEmis: '19' }],
    ['código com 7 dígitos', { codigo: '1234567' }],
  ])('campo mal formado é erro de quem chama: %s', (_caso, opcoes) => {
    expect(() => gerarChave(opcoes)).toThrow(TypeError)
  })

  test('completarChave acrescenta o DV ASCII − 48', () => {
    expect(completarChave('35261112ABC34501DE3565001000050212147628832')).toBe(
      '35261112ABC34501DE35650010000502121476288322',
    )
    expect(() => completarChave('3526')).toThrow(TypeError)
  })
})

describe('gerarQr', () => {
  const chave = gerarChave({ aamm: '2611', sorteio: sorteioComSemente(5) })

  test('usa um endereço sintético (.test) e leva a chave', () => {
    expect(new URL(ENDERECO_QR_SINTETICO).hostname.endsWith('.test')).toBe(true)
    for (const versao of [1, 2, 3] as const) {
      const texto = gerarQr(versao, chave)
      expect(texto.startsWith(ENDERECO_QR_SINTETICO)).toBe(true)
      expect(texto).toContain(chave)
    }
  })

  test('formatos: v1 por chNFe, v2 e v3 por p', () => {
    expect(new URL(gerarQr(1, chave)).searchParams.get('chNFe')).toBe(chave)
    expect(new URL(gerarQr(1, chave)).searchParams.get('tpAmb')).toBe('1')
    expect(new URL(gerarQr(2, chave)).searchParams.get('p')?.split('|')).toHaveLength(5)
    expect(new URL(gerarQr(2, chave, { contingencia: true })).searchParams.get('p')?.split('|')).toHaveLength(8)
    expect(new URL(gerarQr(3, chave)).searchParams.get('p')).toBe(`${chave}|3|1`)
    expect(new URL(gerarQr(3, chave, { contingencia: true })).searchParams.get('p')?.split('|')).toHaveLength(8)
    expect(new URL(gerarQr(3, chave, { ambiente: 2 })).searchParams.get('p')).toBe(`${chave}|3|2`)
  })

  test('endereço próprio (para os ataques de host falso)', () => {
    const texto = gerarQr(3, chave, { endereco: 'https://www.fazenda.sp.gov.br.exemplo.test/qrcode' })
    expect(new URL(texto).hostname).toBe('www.fazenda.sp.gov.br.exemplo.test')
  })
})
