import { describe, expect, test } from 'vitest'
import { gerarChave, gerarCnpj, gerarQr, sorteioComSemente } from '@baly/core/nfce/sintetico'
import { chaveDoCodigoDeBarras, chaveDoQr } from './chaveLida.ts'

const sorteio = sorteioComSemente(42)
const NFCE = gerarChave({ sorteio })
const NFE = gerarChave({ sorteio, modelo: '55' })

describe('chave do QR da NFC-e, lida no aparelho (lerQr do core)', () => {
  test.each([1, 2, 3] as const)('QR v%s → a chave', (versao) => {
    expect(chaveDoQr(gerarQr(versao, NFCE))).toEqual({ ok: true, chave: NFCE })
  })

  test.each([2, 3] as const)('QR v%s de contingência → a chave', (versao) => {
    expect(chaveDoQr(gerarQr(versao, NFCE, { contingencia: true }))).toEqual({ ok: true, chave: NFCE })
  })

  test.each([1, 2, 3] as const)('QR v%s de homologação → qr_homologacao', (versao) => {
    expect(chaveDoQr(gerarQr(versao, NFCE, { ambiente: 2 }))).toEqual({ ok: false, erro: 'qr_homologacao' })
  })

  test('só a chave sai: versão, ambiente e o resto do QR ficam no aparelho', () => {
    const lida = chaveDoQr(gerarQr(2, NFCE))
    expect(Object.keys(lida).sort()).toEqual(['chave', 'ok'])
  })

  test.each([
    ['texto qualquer', 'não é URL'],
    ['javascript:alert(1)', 'protocolo que não é http(s)'],
    [`https://exemplo.test/?p=${NFCE}|9|1`, 'versão desconhecida'],
    [`https://exemplo.test/?p=${NFCE}|2|1&p=${NFCE}|2|1`, 'parâmetro repetido'],
    ['https://exemplo.test/?p=123|2|1', 'chave fora do formato'],
  ])('%s → qr_nao_reconhecido (%s)', (texto) => {
    expect(chaveDoQr(texto)).toEqual({ ok: false, erro: 'qr_nao_reconhecido' })
  })

  test('chave de NF-e (55) dentro de um QR não é aceita: a NF-e não tem QR', () => {
    expect(chaveDoQr(gerarQr(2, NFE))).toEqual({ ok: false, erro: 'qr_nao_reconhecido' })
  })

  test('texto longo demais nem é analisado', () => {
    expect(chaveDoQr(`https://exemplo.test/?p=${NFCE}|2|1&x=${'a'.repeat(2000)}`)).toEqual({
      ok: false,
      erro: 'qr_nao_reconhecido',
    })
  })
})

describe('chave do código de barras do DANFE (NF-e, CODE-128)', () => {
  test('chave de modelo 55 com CNPJ alfanumérico (letras nas posições 7 a 18) → a chave', () => {
    expect(NFE).toMatch(/[A-Z]/)
    expect(chaveDoCodigoDeBarras(NFE)).toBe(NFE)
  })

  test('chave de modelo 55 com CNPJ só de dígitos → a chave', () => {
    const numerica = gerarChave({ sorteio, modelo: '55', cnpj: gerarCnpj({ sorteio, alfanumerico: false }) })
    expect(chaveDoCodigoDeBarras(numerica)).toBe(numerica)
  })

  test('chave de NFC-e no código de barras → null (a NFC-e se lê pelo QR)', () => {
    expect(chaveDoCodigoDeBarras(NFCE)).toBeNull()
  })

  test.each(['', '123', 'https://exemplo.test', `${NFE}0`, 'x'.repeat(200)])('%s → null', (texto) => {
    expect(chaveDoCodigoDeBarras(texto)).toBeNull()
  })
})
