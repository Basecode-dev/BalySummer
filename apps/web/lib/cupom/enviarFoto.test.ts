import { afterEach, describe, expect, test, vi } from 'vitest'
import { enviarFoto, urlDeUploadValida } from './enviarFoto.ts'

const ORIGEM = 'https://abcdefghijklmnopqrst.supabase.co'
const URL_ASSINADA = `${ORIGEM}/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=eyJhbGciOi.eyJzdWIiOi.assinatura`
const LOCAL = 'http://127.0.0.1:54321'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('URL de upload aceita', () => {
  test('URL assinada do Storage, na origem do projeto, em HTTPS', () => {
    expect(urlDeUploadValida(URL_ASSINADA, ORIGEM)).toBe(true)
  })

  test('loopback da pilha local do CI, quando é essa a origem que o servidor mandou', () => {
    expect(urlDeUploadValida(`${LOCAL}/storage/v1/object/upload/sign/cupons-upload/a.jpg?token=x`, LOCAL)).toBe(true)
  })

  test.each([
    ['https://atacante.example/storage/v1/object/upload/sign/x', 'outro host em HTTPS'],
    ['https://abcdefghijklmnopqrsx.supabase.co/storage/v1/object/upload/sign/a.jpg', 'outro projeto do Supabase'],
    ['https://abcdefghijklmnopqrst.supabase.co.atacante.example/storage/v1/object/upload/sign/a.jpg', 'sufixo'],
    ['https://abcdefghijklmnopqrst.supabase.co:8443/storage/v1/object/upload/sign/a.jpg', 'outra porta'],
    ['http://localhost:54321/storage/v1/object/upload/sign/a.jpg', 'loopback com a origem de produção'],
    ['http://127.0.0.1:54321/storage/v1/object/upload/sign/a.jpg', 'loopback com a origem de produção'],
    ['http://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/a.jpg', 'HTTP no host do projeto'],
    ['https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/cupons/a.jpg', 'caminho que não é de upload assinado'],
    ['https://user:senha@abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/a.jpg', 'credencial na URL'],
    ['javascript:alert(1)', 'esquema perigoso'],
    ['não é url', 'texto'],
  ])('%s → recusada (%s)', (url) => {
    expect(urlDeUploadValida(url, ORIGEM)).toBe(false)
  })

  test('sem origem conhecida, nada passa (falha fechado)', () => {
    expect(urlDeUploadValida(URL_ASSINADA, null)).toBe(false)
  })

  test('na pilha local, outra porta de loopback ou o host do projeto são recusados', () => {
    expect(urlDeUploadValida('http://127.0.0.1:9999/storage/v1/object/upload/sign/a.jpg', LOCAL)).toBe(false)
    expect(urlDeUploadValida('http://localhost:54321/storage/v1/object/upload/sign/a.jpg', LOCAL)).toBe(false)
    expect(urlDeUploadValida(URL_ASSINADA, LOCAL)).toBe(false)
  })

  test.each([`${ORIGEM}/`, `${ORIGEM}/storage`, 'https://u:s@abcdefghijklmnopqrst.supabase.co', 'lixo'])(
    'origem que não é pura (%s) → recusa',
    (origem) => {
      expect(urlDeUploadValida(URL_ASSINADA, origem)).toBe(false)
    },
  )
})

describe('PUT direto do navegador', () => {
  test('corpo cru JPEG, x-upsert false, sem cookie, sem Referer e sem a chave do Supabase', async () => {
    const buscar = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })))
    vi.stubGlobal('fetch', buscar)
    const foto = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

    expect(await enviarFoto(URL_ASSINADA, foto, ORIGEM)).toEqual({ ok: true, status: 200 })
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
    expect(await enviarFoto(URL_ASSINADA, new Blob(['x']), ORIGEM)).toEqual({ ok: false, status: 409 })
  })

  test('rede caída → ok falso, sem exceção', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('rede'))),
    )
    expect(await enviarFoto(URL_ASSINADA, new Blob(['x']), ORIGEM)).toEqual({ ok: false, status: null })
  })

  test.each([
    ['https://exemplo.test/coletor', ORIGEM],
    ['https://atacante.example/storage/v1/object/upload/sign/x', ORIGEM],
    [URL_ASSINADA, null],
  ])('URL fora da origem do projeto (%s, origem %s) nem chega ao fetch', async (url, origem) => {
    const buscar = vi.fn()
    vi.stubGlobal('fetch', buscar)
    expect(await enviarFoto(url, new Blob(['x']), origem)).toEqual({ ok: false, status: null })
    expect(buscar).not.toHaveBeenCalled()
  })
})
