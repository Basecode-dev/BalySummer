import { describe, expect, expectTypeOf, test, vi } from 'vitest'
import type { DbAdmin } from '../db/dbAdmin.ts'
import { BUCKET_FOTOS, BUCKET_UPLOAD, criarArmazemDeFotos } from './armazem.ts'
import type { StorageDoSupabase } from './armazem.ts'

const CAMINHO = '0b6f2d4e-6a1c-4c55-9a64-2f1f0a3b5c7d/5e0d9b1a-3c2f-4b8e-9d7a-1f2e3d4c5b6a.jpg'
const naoEncontrado = { name: 'StorageApiError', status: 400, statusCode: '404', code: 'NoSuchKey' }
const foraDoAr = { name: 'StorageUnknownError', status: undefined }

/** Storage do supabase-js dublado: cada bucket com os mesmos métodos espiões. */
function storageDublado() {
  const arquivos = {
    createSignedUploadUrl: vi.fn<StorageDoArquivos['createSignedUploadUrl']>(() =>
      Promise.resolve({
        data: { signedUrl: 'https://x.supabase.co/storage/v1/object/upload/sign/a?token=t' },
        error: null,
      }),
    ),
    info: vi.fn<StorageDoArquivos['info']>(() => Promise.resolve({ data: { size: 1234 }, error: null })),
    download: vi.fn<StorageDoArquivos['download']>(() =>
      Promise.resolve({ data: new Blob([Uint8Array.of(0xff, 0xd8, 0xff)]), error: null }),
    ),
    upload: vi.fn<StorageDoArquivos['upload']>(() => Promise.resolve({ data: { path: CAMINHO }, error: null })),
    remove: vi.fn<StorageDoArquivos['remove']>(() => Promise.resolve({ data: [], error: null })),
  }
  const from = vi.fn<StorageDoSupabase['from']>(() => arquivos)
  return { storage: { from } satisfies StorageDoSupabase, from, arquivos }
}
type StorageDoArquivos = ReturnType<StorageDoSupabase['from']>

describe('armazém de fotos (Storage com a chave secreta)', () => {
  test('o storage do dbAdmin cabe no armazém (o compilador confere)', () => {
    expectTypeOf<DbAdmin['storage']>().toExtend<StorageDoSupabase>()
  })

  test('URL de upload no cupons-upload, sem upsert, para o caminho dado', async () => {
    const { storage, from, arquivos } = storageDublado()
    const url = await criarArmazemDeFotos(storage).urlDeUpload(CAMINHO)
    expect(url).toBe('https://x.supabase.co/storage/v1/object/upload/sign/a?token=t')
    expect(from).toHaveBeenCalledWith(BUCKET_UPLOAD)
    expect(BUCKET_UPLOAD).toBe('cupons-upload')
    expect(arquivos.createSignedUploadUrl).toHaveBeenCalledWith(CAMINHO, { upsert: false })
  })

  test('URL de upload com erro ou exceção → null (nunca lança)', async () => {
    const { storage, arquivos } = storageDublado()
    arquivos.createSignedUploadUrl.mockResolvedValueOnce({ data: null, error: foraDoAr })
    arquivos.createSignedUploadUrl.mockRejectedValueOnce(new Error('rede'))
    const armazem = criarArmazemDeFotos(storage)
    expect(await armazem.urlDeUpload(CAMINHO)).toBeNull()
    expect(await armazem.urlDeUpload(CAMINHO)).toBeNull()
  })

  test('metadados: tamanho sem baixar; objeto ausente → existe: false; falha → null', async () => {
    const { storage, from, arquivos } = storageDublado()
    const armazem = criarArmazemDeFotos(storage)
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toEqual({ existe: true, bytes: 1234 })
    expect(from).toHaveBeenLastCalledWith(BUCKET_UPLOAD)
    expect(arquivos.download).not.toHaveBeenCalled()

    arquivos.info.mockResolvedValueOnce({ data: {}, error: null })
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toEqual({ existe: true, bytes: null })
    arquivos.info.mockResolvedValueOnce({ data: null, error: naoEncontrado })
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toEqual({ existe: false, bytes: null })
    arquivos.info.mockResolvedValueOnce({ data: null, error: { status: 404 } })
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toEqual({ existe: false, bytes: null })
    arquivos.info.mockResolvedValueOnce({ data: null, error: foraDoAr })
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toBeNull()
    arquivos.info.mockRejectedValueOnce(new Error('rede'))
    expect(await armazem.metadadosDoOriginal(CAMINHO)).toBeNull()
  })

  test('download do cupons-upload: bytes; acima do máximo → grande; ausente; indisponível', async () => {
    const { storage, from, arquivos } = storageDublado()
    const armazem = criarArmazemDeFotos(storage)
    expect(await armazem.baixarOriginal(CAMINHO, 10)).toEqual({ ok: true, bytes: Uint8Array.of(0xff, 0xd8, 0xff) })
    expect(from).toHaveBeenLastCalledWith(BUCKET_UPLOAD)
    expect(await armazem.baixarOriginal(CAMINHO, 2)).toEqual({ ok: false, motivo: 'grande' })
    arquivos.download.mockResolvedValueOnce({ data: null, error: naoEncontrado })
    expect(await armazem.baixarOriginal(CAMINHO, 10)).toEqual({ ok: false, motivo: 'ausente' })
    arquivos.download.mockResolvedValueOnce({ data: null, error: foraDoAr })
    expect(await armazem.baixarOriginal(CAMINHO, 10)).toEqual({ ok: false, motivo: 'indisponivel' })
    arquivos.download.mockRejectedValueOnce(new Error('rede'))
    expect(await armazem.baixarOriginal(CAMINHO, 10)).toEqual({ ok: false, motivo: 'indisponivel' })
  })

  test('foto final no bucket cupons, como image/jpeg e sem upsert', async () => {
    const { storage, from, arquivos } = storageDublado()
    const armazem = criarArmazemDeFotos(storage)
    const bytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)
    expect(await armazem.gravarFinal(CAMINHO, bytes)).toBe(true)
    expect(from).toHaveBeenLastCalledWith(BUCKET_FOTOS)
    expect(BUCKET_FOTOS).toBe('cupons')
    expect(arquivos.upload).toHaveBeenCalledWith(CAMINHO, bytes, { contentType: 'image/jpeg', upsert: false })
    arquivos.upload.mockResolvedValueOnce({ data: null, error: { status: 409, statusCode: '409' } })
    expect(await armazem.gravarFinal(CAMINHO, bytes)).toBe(false)
    arquivos.upload.mockRejectedValueOnce(new Error('rede'))
    expect(await armazem.gravarFinal(CAMINHO, bytes)).toBe(false)
  })

  test('apagar só a foto final (cupons), sem lançar', async () => {
    const { storage, from, arquivos } = storageDublado()
    const armazem = criarArmazemDeFotos(storage)
    expect(await armazem.apagarFinal(CAMINHO)).toBe(true)
    expect(from).toHaveBeenLastCalledWith(BUCKET_FOTOS)
    expect(arquivos.remove).toHaveBeenCalledWith([CAMINHO])
    arquivos.remove.mockResolvedValueOnce({ data: null, error: foraDoAr })
    expect(await armazem.apagarFinal(CAMINHO)).toBe(false)
    arquivos.remove.mockRejectedValueOnce(new Error('rede'))
    expect(await armazem.apagarFinal(CAMINHO)).toBe(false)
  })

  test('P-108: o armazém não tem como apagar o original (ele é do job limpar-fotos)', () => {
    const { storage } = storageDublado()
    expect(Object.keys(criarArmazemDeFotos(storage)).sort()).toEqual([
      'apagarFinal',
      'baixarOriginal',
      'gravarFinal',
      'metadadosDoOriginal',
      'urlDeUpload',
    ])
  })
})
