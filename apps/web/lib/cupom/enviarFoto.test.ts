import { afterEach, describe, expect, test, vi } from 'vitest'
import { enviarFoto, urlDeUploadValida } from './enviarFoto.ts'

const URL_ASSINADA =
  'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=eyJhbGciOi.eyJzdWIiOi.assinatura'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('URL de upload aceita', () => {
  test('URL assinada do Storage em HTTPS', () => {
    expect(urlDeUploadValida(URL_ASSINADA)).toBe(true)
  })

  test('loopback da pilha local do CI', () => {
    expect(urlDeUploadValida('http://127.0.0.1:54321/storage/v1/object/upload/sign/cupons-upload/a.jpg?token=x')).toBe(
      true,
    )
  })

  test.each([
    ['http://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/a.jpg', 'HTTP fora do loopback'],
    ['https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/cupons/a.jpg', 'caminho que não é de upload assinado'],
    ['https://user:senha@exemplo.test/storage/v1/object/upload/sign/a.jpg', 'credencial na URL'],
    ['javascript:alert(1)', 'esquema perigoso'],
    ['não é url', 'texto'],
  ])('%s → recusada (%s)', (url) => {
    expect(urlDeUploadValida(url)).toBe(false)
  })
})

describe('PUT direto do navegador', () => {
  test('corpo cru JPEG, x-upsert false, sem cookie, sem Referer e sem a chave do Supabase', async () => {
    const buscar = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })))
    vi.stubGlobal('fetch', buscar)
    const foto = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

    expect(await enviarFoto(URL_ASSINADA, foto)).toEqual({ ok: true, status: 200 })
    expect(buscar).toHaveBeenCalledTimes(1)
    const [url, opcoes] = buscar.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(URL_ASSINADA)
    expect(opcoes).toMatchObject({
      method: 'PUT',
      body: foto,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    expect(opcoes.headers).toEqual({ 'content-type': 'image/jpeg', 'x-upsert': 'false' })
    const nomes = Object.keys(opcoes.headers ?? {}).map((n) => n.toLowerCase())
    expect(nomes).not.toContain('apikey')
    expect(nomes).not.toContain('authorization')
  })

  test('recusa do Storage (ex.: 409 do 2º PUT) → ok falso com o código, sem ler o corpo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{"path":"u/f.jpg"}', { status: 409 }))),
    )
    expect(await enviarFoto(URL_ASSINADA, new Blob(['x']))).toEqual({ ok: false, status: 409 })
  })

  test('rede caída → ok falso, sem exceção', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('rede'))),
    )
    expect(await enviarFoto(URL_ASSINADA, new Blob(['x']))).toEqual({ ok: false, status: null })
  })

  test('URL fora do Storage nem chega ao fetch', async () => {
    const buscar = vi.fn()
    vi.stubGlobal('fetch', buscar)
    expect(await enviarFoto('https://exemplo.test/coletor', new Blob(['x']))).toEqual({ ok: false, status: null })
    expect(buscar).not.toHaveBeenCalled()
  })
})
