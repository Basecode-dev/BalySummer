import { describe, expect, test } from 'vitest'
import {
  app1ExifComGps,
  ARQUIVOS_HOSTIS,
  dadosCinza,
  fotoCupomSintetica,
  GPS_SINTETICO,
  jpegMinimo,
  MARCADOR,
  segmento,
  sof,
} from './sintetico.ts'

describe('gerador de JPEG sintético', () => {
  test('jpegMinimo: SOI, APP0 (JFIF) no começo, EOI no fim e as dimensões no SOF', () => {
    const jpeg = jpegMinimo({ largura: 0x0123, altura: 0x0456 })
    expect([...jpeg.slice(0, 4)]).toEqual([0xff, MARCADOR.SOI, 0xff, MARCADOR.APP0])
    expect(String.fromCharCode(...jpeg.slice(6, 10))).toBe('JFIF')
    expect([...jpeg.slice(-2)]).toEqual([0xff, MARCADOR.EOI])
    const s = sof(0x0123, 0x0456)
    expect([...s.slice(0, 4)]).toEqual([0xff, MARCADOR.SOF0, 0, 11])
    expect([...s.slice(5, 9)]).toEqual([0x04, 0x56, 0x01, 0x23])
  })

  test('segmento: o tamanho conta os próprios 2 bytes; acima de 65.535 é erro', () => {
    expect([...segmento(MARCADOR.COM, 'ab')]).toEqual([0xff, MARCADOR.COM, 0, 4, 0x61, 0x62])
    expect(() => segmento(MARCADOR.COM, new Uint8Array(65534))).toThrow(RangeError)
  })

  test.each([
    [8, 8, [0x3f]],
    [16, 8, [0x0f]],
    [24, 8, [0x03]],
    [32, 8, [0x00]],
    [9, 1, [0x0f]],
  ])('dadosCinza %i × %i: 2 bits zero por bloco, completados com 1', (largura, altura, esperado) => {
    expect([...dadosCinza(largura, altura)]).toEqual(esperado)
  })

  test('EXIF com GPS: TIFF big-endian, IFD do GPS no offset 26 e latitude no 56', () => {
    const app1 = app1ExifComGps()
    expect(String.fromCharCode(...app1.slice(4, 10))).toBe('Exif\0\0')
    const tiff = app1.slice(10)
    expect(String.fromCharCode(...tiff.slice(0, 2))).toBe('MM')
    expect([...tiff.slice(10, 12)]).toEqual([0x88, 0x25])
    expect([...tiff.slice(18, 22)]).toEqual([0, 0, 0, 26])
    expect(tiff.slice(56, 80)).toEqual(GPS_SINTETICO)
  })

  test('foto do cupom sintética fica abaixo de 3 MB e traz lixo depois do EOI', () => {
    const foto = fotoCupomSintetica()
    expect(foto.length).toBeLessThan(3_145_728)
    expect(String.fromCharCode(...foto.slice(-43, -37))).toBe('<html>')
  })

  test('cada arquivo hostil devolve bytes novos a cada chamada', () => {
    for (const hostil of Object.values(ARQUIVOS_HOSTIS)) expect(hostil.bytes()).not.toBe(hostil.bytes())
  })
})
