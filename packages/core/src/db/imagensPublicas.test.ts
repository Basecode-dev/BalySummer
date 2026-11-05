import { describe, expect, test } from 'vitest'
import { urlPublicaDaImagemDoPremio } from './imagensPublicas.ts'

const PROJETO = 'https://abcdefghij0123456789.supabase.co'
const CAMINHO = '12/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg'

describe('URL pública da foto do brinde (bucket premios)', () => {
  test('monta com a origem do projeto e o caminho do banco', () => {
    expect(urlPublicaDaImagemDoPremio(PROJETO, CAMINHO)).toBe(`${PROJETO}/storage/v1/object/public/premios/${CAMINHO}`)
    expect(urlPublicaDaImagemDoPremio(`${PROJETO}/`, CAMINHO)).toBe(
      `${PROJETO}/storage/v1/object/public/premios/${CAMINHO}`,
    )
    expect(urlPublicaDaImagemDoPremio('http://127.0.0.1:54321', CAMINHO)).toBe(
      `http://127.0.0.1:54321/storage/v1/object/public/premios/${CAMINHO}`,
    )
  })

  test('caminho fora do formato do banco, nulo ou URL do projeto sem HTTPS: null', () => {
    for (const caminho of [
      null,
      undefined,
      '',
      '../cupons/1/x.jpg',
      '12/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.png',
      '0/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg',
      '12/1B9D6BCD-BBFD-4B2D-9B5D-AB8DFBBD4BED.jpg',
      `${CAMINHO}?x=1`,
      `/${CAMINHO}`,
    ]) {
      expect(urlPublicaDaImagemDoPremio(PROJETO, caminho)).toBeNull()
    }
    for (const base of ['http://abcdefghij0123456789.supabase.co', 'nada', 'https://u:s@x.supabase.co', 'ftp://x']) {
      expect(urlPublicaDaImagemDoPremio(base, CAMINHO)).toBeNull()
    }
  })
})
