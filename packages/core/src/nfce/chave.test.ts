import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import {
  CODIGO_SQL_DA_CHAVE,
  cnpjValido,
  decomporChave,
  dvChave,
  formatarCnpj,
  hojeEmSaoPaulo,
  modeloDoDocumento,
  normalizarChave,
  validarChave,
  validarEstruturaChave,
} from './chave.ts'

// Chaves do 004_cupons.test.sql, geradas por uma implementação independente (DV da chave correto).
const ALFANUMERICA = '35261112ABC34501DE35650010000502121476288322' // CNPJ 12.ABC.345/01DE-35, exemplo da Receita
const ANTIGA = '35261112345678000190650010000502111476209132' // CNPJ 12345678000190: DV do CNPJ inválido (AC-29)
const PERIODO = { inicio: '2026-10-01', fim: '2027-02-28', hoje: '2026-11-15' }

/** A chave ALFANUMERICA com outro modelo (posições 21–22) e outro tpEmis (posição 35), com o DV refeito. */
function comModeloETpEmis(modelo: string, tp: string): string {
  const base = ALFANUMERICA.slice(0, 20) + modelo + ALFANUMERICA.slice(22, 34) + tp + ALFANUMERICA.slice(35, 43)
  return base + String(dvChave(base))
}

const VetoresSchema = z.object({
  versao: z.literal(1),
  vetores: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        chave: z.string(),
        inicio: z.iso.date(),
        fim: z.iso.date(),
        hoje: z.iso.date(),
        esperado: z.string().nullable(),
        sql: z.string().nullable(),
        descricao: z.string().min(1),
      }),
    )
    .min(50),
})
const { vetores } = VetoresSchema.parse(
  JSON.parse(readFileSync(new URL('./vetores-chave.json', import.meta.url), 'utf8')) as unknown,
)

describe('S03-V1 validarChave: a mesma tabela de casos do pgTAP (vetores-chave.json)', () => {
  test.each(vetores.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    expect(validarChave(v.chave, { inicio: v.inicio, fim: v.fim, hoje: v.hoje })).toBe(v.esperado)
  })

  test.each(vetores.map((v) => [v.id, v] as const))('%s: código SQL correspondente', (_id, v) => {
    expect(v.esperado === null ? null : CODIGO_SQL_DA_CHAVE[v.esperado as keyof typeof CODIGO_SQL_DA_CHAVE]).toBe(v.sql)
  })

  test('os vetores cobrem todos os códigos da chave e as chaves válidas', () => {
    const codigos = new Set(vetores.map((v) => v.esperado))
    expect([...codigos].sort()).toEqual([...Object.keys(CODIGO_SQL_DA_CHAVE), null].sort())
  })
})

describe('S03-V1 validarChave: regras da S-03', () => {
  test('aceita a chave alfanumérica com DV ASCII − 48', () => {
    expect(validarChave(ALFANUMERICA, PERIODO)).toBeNull()
  })

  test('recusa as chaves de teste antigas, de CNPJ inválido (AC-29)', () => {
    expect(validarChave(ANTIGA, PERIODO)).toBe('chave_cnpj_dv')
  })

  test('NFC-e: tpEmis 1, 4 (EPEC, a critério da UF) e 9 passam; os demais são recusados', () => {
    expect(validarChave(comModeloETpEmis('65', '1'), PERIODO)).toBeNull()
    expect(validarChave(comModeloETpEmis('65', '4'), PERIODO)).toBeNull()
    expect(validarChave(comModeloETpEmis('65', '9'), PERIODO)).toBeNull()
    for (const tp of ['0', '2', '3', '5', '6', '7', '8'])
      expect(validarChave(comModeloETpEmis('65', tp), PERIODO)).toBe('chave_tpemis')
  })

  test('S-09: NF-e (modelo 55) passa com tpEmis de 1 a 7; 0, 8 e 9 (só da NFC-e) são recusados', () => {
    for (const tp of ['1', '2', '3', '4', '5', '6', '7'])
      expect(validarChave(comModeloETpEmis('55', tp), PERIODO)).toBeNull()
    for (const tp of ['0', '8', '9']) expect(validarChave(comModeloETpEmis('55', tp), PERIODO)).toBe('chave_tpemis')
  })

  test('S-09: outros modelos continuam recusados (CF-e SAT, CT-e, papel)', () => {
    for (const modelo of ['59', '57', '01', '56', '00'])
      expect(validarChave(comModeloETpEmis(modelo, '1'), PERIODO)).toBe('chave_modelo')
  })

  test('mês futuro depende de "hoje" (São Paulo); o mês corrente não é futuro', () => {
    expect(validarChave(ALFANUMERICA, { ...PERIODO, hoje: '2026-10-31' })).toBe('chave_futura')
    expect(validarChave(ALFANUMERICA, { ...PERIODO, hoje: '2026-11-01' })).toBeNull()
  })

  test('o período vale o mês inteiro do início e do fim', () => {
    expect(validarChave(ALFANUMERICA, { inicio: '2026-11-30', fim: '2026-11-30', hoje: '2026-11-30' })).toBeNull()
    expect(validarChave(ALFANUMERICA, { inicio: '2026-12-01', fim: '2027-02-28', hoje: '2026-12-10' })).toBe(
      'chave_fora_periodo',
    )
    expect(validarChave(ALFANUMERICA, { inicio: '2026-09-01', fim: '2026-10-31', hoje: '2026-12-10' })).toBe(
      'chave_fora_periodo',
    )
  })

  test.each([
    ['início mal formado', { inicio: '2026-1-01', fim: '2027-02-28', hoje: '2026-11-15' }],
    ['fim mal formado', { inicio: '2026-10-01', fim: '28/02/2027', hoje: '2026-11-15' }],
    ['hoje mal formado', { inicio: '2026-10-01', fim: '2027-02-28', hoje: '' }],
  ])('período com %s é erro de quem chama', (_caso, periodo) => {
    expect(() => validarChave(ALFANUMERICA, periodo)).toThrow(TypeError)
  })

  test('validarEstruturaChave confere tudo menos o período e o mês futuro', () => {
    expect(validarEstruturaChave(ALFANUMERICA)).toBeNull()
    expect(validarEstruturaChave(ANTIGA)).toBe('chave_cnpj_dv')
    const futura = '352912' + ALFANUMERICA.slice(6, 43)
    expect(validarEstruturaChave(futura + String(dvChave(futura)))).toBeNull()
    const mes13 = '352613' + ALFANUMERICA.slice(6, 43)
    expect(validarEstruturaChave(mes13 + String(dvChave(mes13)))).toBe('chave_formato')
  })

  test('valor que não é texto é chave_formato, sem exceção', () => {
    expect(validarEstruturaChave(null as unknown as string)).toBe('chave_formato')
    expect(validarChave(44 as unknown as string, PERIODO)).toBe('chave_formato')
  })
})

describe('normalizarChave', () => {
  test('tira espaços (inclusive os do meio) e passa as letras a maiúsculas', () => {
    expect(normalizarChave('  3526 1112ab c34501de35 6500 1000 0502 1214 7628 8322\n')).toBe(ALFANUMERICA)
  })

  test('S03-02: chave digitada com minúsculas, espaços e CNPJ com letras fica válida depois de normalizada', () => {
    expect(validarChave(normalizarChave(ALFANUMERICA.toLowerCase().replace(/(.{4})/g, '$1 ')), PERIODO)).toBeNull()
  })

  test('não converte caracteres fora do ASCII em letras válidas', () => {
    // "ﬀ" (ligadura) vira "FF" com toUpperCase(); a normalização só mexe em a-z.
    expect(normalizarChave('3526ﬀ')).toBe('3526ﬀ')
    expect(normalizarChave('ß')).toBe('ß')
  })

  test('não troca outros caracteres: pontos e hífens continuam e a chave fica inválida', () => {
    expect(normalizarChave('35.26-11')).toBe('35.26-11')
  })
})

describe('dígitos verificadores', () => {
  test('DV da chave: módulo 11, pesos 2 a 9 da direita, valor = ASCII − 48', () => {
    expect(dvChave(ALFANUMERICA.slice(0, 43))).toBe(2)
    expect(dvChave(ANTIGA.slice(0, 43))).toBe(2)
  })

  test.each([
    ['12ABC34501DE35', true], // exemplo oficial da Receita Federal
    ['11222333000181', true],
    ['12345678000195', true],
    ['12345678000190', false],
    ['23456789000101', false],
    ['12ABC34501DE36', false],
    ['12ABD34501DE35', false],
    ['00000000000000', false], // o DV confere, mas é sequência repetida
    ['99999999999999', false],
    ['12ABC34501DE3', false],
    ['12ABC34501DE355', false],
    ['12abc34501de35', false],
    ['12ABC34501DEA5', false],
  ])('CNPJ %s → %s', (cnpj, valido) => {
    expect(cnpjValido(cnpj)).toBe(valido)
  })
})

describe('decomporChave e formatarCnpj', () => {
  test('separa os campos da chave (K3)', () => {
    expect(decomporChave(ALFANUMERICA)).toEqual({
      chave: ALFANUMERICA,
      codigoUf: '35',
      uf: 'SP',
      emissao: '11/2026',
      cnpj: '12ABC34501DE35',
      cnpjFormatado: '12.ABC.345/01DE-35',
      modelo: 65,
      documento: 'nfce',
      serie: 1,
      numero: 50212,
      tpEmis: 1,
      contingencia: false,
    })
  })

  test('S-09: decompõe a NF-e (modelo 55) e marca a contingência pelo tpEmis', () => {
    const nfe = comModeloETpEmis('55', '6')
    expect(decomporChave(nfe)).toMatchObject({ modelo: 55, documento: 'nfe', tpEmis: 6, contingencia: true })
    expect(decomporChave(comModeloETpEmis('55', '1'))).toMatchObject({ documento: 'nfe', contingencia: false })
    // Regime especial NFF (tpEmis 3) é emissão própria, não contingência.
    expect(decomporChave(comModeloETpEmis('55', '3'))).toMatchObject({ tpEmis: 3, contingencia: false })
    expect(decomporChave(comModeloETpEmis('65', '9'))).toMatchObject({
      documento: 'nfce',
      tpEmis: 9,
      contingencia: true,
    })
    expect(decomporChave(comModeloETpEmis('65', '4'))).toMatchObject({ tpEmis: 4, contingencia: true })
  })

  test('S-09: modeloDoDocumento lê o modelo da chave (55 → nfe, 65 → nfce, outro → null)', () => {
    expect(modeloDoDocumento(ALFANUMERICA)).toBe('nfce')
    expect(modeloDoDocumento(comModeloETpEmis('55', '1'))).toBe('nfe')
    expect(modeloDoDocumento(comModeloETpEmis('59', '1'))).toBeNull()
    expect(modeloDoDocumento('123')).toBeNull()
  })

  test('chave com problema de estrutura não é decomposta', () => {
    expect(decomporChave(ANTIGA)).toBeNull()
    expect(decomporChave('123')).toBeNull()
  })

  test('formata CNPJ numérico e alfanumérico', () => {
    expect(formatarCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatarCnpj('12ABC34501DE35')).toBe('12.ABC.345/01DE-35')
  })
})

describe('hojeEmSaoPaulo', () => {
  test('usa o fuso de São Paulo (UTC−3), não o da máquina', () => {
    expect(hojeEmSaoPaulo(new Date('2026-11-01T02:59:59Z'))).toBe('2026-10-31')
    expect(hojeEmSaoPaulo(new Date('2026-11-01T03:00:00Z'))).toBe('2026-11-01')
    expect(hojeEmSaoPaulo(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12-31')
  })
})

describe('nfce roda no navegador', () => {
  test.each(['chave.ts', 'qr.ts', 'index.ts'])('%s não usa API do Node', (arquivo) => {
    const codigo = readFileSync(new URL(`./${arquivo}`, import.meta.url), 'utf8')
    expect(codigo).not.toMatch(/from ['"]node:|require\(|\bBuffer\b|\bprocess\./)
  })
})
