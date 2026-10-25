import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import {
  enviarArquivo,
  fotoSinteticaVariada,
  lerArquivoDaFoto,
  lerItens,
  MAX_BYTES_DO_ARQUIVO,
} from './cupomArquivo.ts'

const ORIGEM = 'https://abcdefghij0123456789.supabase.co'
const URL_UPLOAD = `${ORIGEM}/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=segredo`
const BYTES = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)

describe('lerItens (--item sku=qtd)', () => {
  test('separa SKU e quantidade de cada --item', () => {
    expect(lerItens(['pipoca_doce=2', 'trad=10'])).toEqual([
      { sku: 'pipoca_doce', qtd: 2 },
      { sku: 'trad', qtd: 10 },
    ])
  })

  test('quantidade fora da faixa segue para o serviço, que responde entrada_invalida', () => {
    expect(lerItens(['trad=0', 'trop=100'])).toEqual([
      { sku: 'trad', qtd: 0 },
      { sku: 'trop', qtd: 100 },
    ])
  })

  test.each(['trad', 'trad=', '=2', 'trad=1.5', 'trad=-1', 'trad=2=3', 'trad=12345'])('"%s" é erro de uso', (item) => {
    expect(() => lerItens([item])).toThrow(ErroDeUso)
  })
})

describe('fotoSinteticaVariada', () => {
  test('JPEG montado em bytes, com dimensões sorteadas: duas fotos não repetem o SHA-256', () => {
    let n = 0
    const sorteio = () => (n++ % 7) / 7
    const a = fotoSinteticaVariada(sorteio)
    const b = fotoSinteticaVariada(sorteio)
    expect([...a.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false)
  })
})

describe('lerArquivoDaFoto (--arquivo)', () => {
  let pasta = ''
  afterEach(() => {
    if (pasta !== '') rmSync(pasta, { recursive: true, force: true })
    pasta = ''
  })

  test('lê o arquivo inteiro', () => {
    pasta = mkdtempSync(join(tmpdir(), 'baly-cupom-'))
    const caminho = join(pasta, 'f.jpg')
    writeFileSync(caminho, BYTES)
    expect([...lerArquivoDaFoto(caminho)]).toEqual([...BYTES])
  })

  test('arquivo inexistente ou grande demais é erro de uso, sem mostrar o conteúdo', () => {
    pasta = mkdtempSync(join(tmpdir(), 'baly-cupom-'))
    expect(() => lerArquivoDaFoto(join(pasta, 'nao-existe.jpg'))).toThrow(ErroDeUso)
    const grande = join(pasta, 'grande.jpg')
    writeFileSync(grande, new Uint8Array(MAX_BYTES_DO_ARQUIVO + 1))
    expect(() => lerArquivoDaFoto(grande)).toThrow(ErroDeUso)
  })
})

describe('enviarArquivo (PUT na url_upload, papel do celular)', () => {
  const resposta = (status: number) =>
    new Response(status < 300 ? '{"Key":"cupons-upload/u/f.jpg"}' : 'erro', { status })

  test('PUT do JPEG na URL do próprio projeto, sem seguir redirecionamento', async () => {
    const buscar = vi.fn<typeof fetch>(() => Promise.resolve(resposta(200)))
    const envio = await enviarArquivo(URL_UPLOAD, BYTES, { origem: ORIGEM, apikey: 'sb_publishable_x', buscar })
    expect(envio).toEqual({ enviado: true, status_http: 200, bytes: 4 })
    const [url, init] = buscar.mock.calls[0] ?? []
    expect(url).toBe(URL_UPLOAD)
    expect(init?.method).toBe('PUT')
    expect(init?.redirect).toBe('error')
    expect(init?.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-upsert': 'false' })
  })

  test('tipo declarado diferente (ataque S03-A3) vai no content-type', async () => {
    const buscar = vi.fn<typeof fetch>(() => Promise.resolve(resposta(415)))
    const envio = await enviarArquivo(URL_UPLOAD, BYTES, {
      origem: ORIGEM,
      apikey: 'sb_publishable_x',
      tipo: 'image/png',
      buscar,
    })
    expect(envio).toEqual({ enviado: false, status_http: 415, bytes: 4 })
    expect(buscar.mock.calls[0]?.[1]?.headers).toMatchObject({ 'content-type': 'image/png' })
  })

  test('Supabase local do CI (http://127.0.0.1): mesma origem do projeto, aceita', async () => {
    const local = 'http://127.0.0.1:54321'
    const buscar = vi.fn<typeof fetch>(() => Promise.resolve(resposta(200)))
    const envio = await enviarArquivo(`${local}/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=t`, BYTES, {
      origem: local,
      apikey: 'k',
      buscar,
    })
    expect(envio.enviado).toBe(true)
  })

  test('falha de rede vira enviado: false, sem exceção', async () => {
    const buscar = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')))
    const envio = await enviarArquivo(URL_UPLOAD, BYTES, { origem: ORIGEM, apikey: 'k', buscar })
    expect(envio).toEqual({ enviado: false, status_http: null, bytes: 4 })
  })

  test.each([
    ['outro host', 'https://evil.example/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=t'],
    ['http', 'http://abcdefghij0123456789.supabase.co/storage/v1/object/upload/sign/cupons-upload/u/f.jpg?token=t'],
    ['outra rota do Storage', `${ORIGEM}/storage/v1/object/cupons-upload/u/f.jpg`],
    ['não é URL', 'nada'],
  ])('URL de %s: recusada sem nenhuma requisição e sem mostrar a URL', async (_caso, url) => {
    const buscar = vi.fn<typeof fetch>()
    const erro = await enviarArquivo(url, BYTES, { origem: ORIGEM, apikey: 'k', buscar }).catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(ErroDeUso)
    const mensagem = erro instanceof Error ? erro.message : ''
    expect(mensagem).not.toContain('token')
    expect(mensagem).not.toContain('evil')
    expect(buscar).not.toHaveBeenCalled()
  })
})
