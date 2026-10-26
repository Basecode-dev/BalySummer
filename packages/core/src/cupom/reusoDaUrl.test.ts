// P-108: a mesma `url_upload` usada duas vezes. O `cupom processar` não apaga o original: o caminho continua ocupado no
// `cupons-upload` e a URL de upload, emitida sem `upsert`, recusa o PUT repetido (o Storage responde 409). Quem apaga o
// original é o job `limpar-fotos`, que só o recebe na lista 3 h depois da emissão (`storage_cleanup_candidates`),
// quando o token de upload do Storage (2 h) já venceu. Storage em memória com a regra do `upsert` do Storage real.
import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { fotoCupomSintetica, jpegMinimo } from '../foto/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import type { Contexto } from '../nucleo/servico.ts'
import { BUCKET_FOTOS, BUCKET_UPLOAD, criarArmazemDeFotos } from './armazem.ts'
import type { ArquivosDoBucket, StorageDoSupabase } from './armazem.ts'
import { dublesDoCupom, hashesDublados, okSql, recusaSql, TOKEN } from './dubles.fixture.ts'
import { criarPedirUpload, criarProcessarFoto } from './index.ts'

const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.78'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-y' }
const ORIGEM = 'https://abcdefghij0123456789.supabase.co'

/** Storage com os dois buckets em memória. A URL assinada leva o token; o token guarda o caminho e o `upsert`. */
function storageEmMemoria() {
  const buckets = new Map<string, Map<string, Uint8Array>>()
  const tokens = new Map<string, { bucket: string; caminho: string; upsert: boolean }>()
  const removidos: { bucket: string; caminhos: string[] }[] = []
  const arquivosDe = (bucket: string) => {
    const existente = buckets.get(bucket)
    if (existente !== undefined) return existente
    const novo = new Map<string, Uint8Array>()
    buckets.set(bucket, novo)
    return novo
  }
  const gravar = (bucket: string, caminho: string, corpo: Uint8Array, upsert: boolean): number => {
    const arquivos = arquivosDe(bucket)
    if (!upsert && arquivos.has(caminho)) return 409
    arquivos.set(caminho, Uint8Array.from(corpo))
    return 200
  }
  const from = (bucket: string): ArquivosDoBucket => ({
    createSignedUploadUrl: (caminho, opcoes) => {
      const token = randomUUID()
      tokens.set(token, { bucket, caminho, upsert: opcoes?.upsert ?? false })
      const signedUrl = `${ORIGEM}/storage/v1/object/upload/sign/${bucket}/${caminho}?token=${token}`
      return Promise.resolve({ data: { signedUrl }, error: null })
    },
    info: (caminho) => {
      const bytes = arquivosDe(bucket).get(caminho)
      return Promise.resolve(
        bytes === undefined
          ? { data: null, error: { status: 400, statusCode: '404' } }
          : { data: { size: bytes.length }, error: null },
      )
    },
    download: (caminho) => {
      const bytes = arquivosDe(bucket).get(caminho)
      return Promise.resolve(
        bytes === undefined
          ? { data: null, error: { status: 400, statusCode: '404' } }
          : { data: new Blob([Uint8Array.from(bytes)]), error: null },
      )
    },
    upload: (caminho, corpo, { upsert }) =>
      Promise.resolve(
        gravar(bucket, caminho, corpo, upsert) === 200
          ? { data: { path: caminho }, error: null }
          : { data: null, error: { status: 400, statusCode: '409' } },
      ),
    remove: (caminhos) => {
      removidos.push({ bucket, caminhos })
      for (const caminho of caminhos) arquivosDe(bucket).delete(caminho)
      return Promise.resolve({ data: [], error: null })
    },
  })
  /** O PUT do celular na `url_upload`: vale o `upsert` gravado no token, não o que o cliente mandar. */
  const putAssinado = (url: string, corpo: Uint8Array): number => {
    const assinado = tokens.get(new URL(url).searchParams.get('token') ?? '')
    if (assinado === undefined) return 400
    return gravar(assinado.bucket, assinado.caminho, corpo, assinado.upsert)
  }
  return { storage: { from } satisfies StorageDoSupabase, arquivosDe, removidos, putAssinado }
}

function cenario(registro = okSql({ ok: true })) {
  const fotoId = randomUUID()
  let reservas = 0
  const dubles = dublesDoCupom({
    issue_upload: () =>
      okSql({ ok: true, id: fotoId, path: `${dubles.usuario}/${fotoId}.jpg`, expira_em: '2026-10-26T15:05:00Z' }),
    // `claim_upload` só reserva uma vez (emitido → processando); depois, `upload_already_processed`.
    claim_upload: () => {
      reservas += 1
      return reservas === 1
        ? okSql({ ok: true, path: `${dubles.usuario}/${fotoId}.jpg` })
        : recusaSql('upload_already_processed')
    },
    register_receipt_photo: registro,
    reject_upload: okSql({ ok: true }),
  })
  const memoria = storageEmMemoria()
  const fotos = criarArmazemDeFotos(memoria.storage)
  const pedirUpload = criarPedirUpload({ fotos, hashes: hashesDublados })
  const processarFoto = criarProcessarFoto({ fotos })
  return {
    ...dubles,
    ...memoria,
    fotoId,
    caminho: `${dubles.usuario}/${fotoId}.jpg`,
    pedir: () => pedirUpload(dubles.deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX }),
    processar: () => processarFoto(dubles.deps, { entrada: { foto_id: fotoId }, token: TOKEN, ctx: CTX }),
  }
}

describe('P-108: a url_upload não serve duas vezes', () => {
  test('processar não apaga o original: nada é removido do cupons-upload', async () => {
    const c = cenario()
    const url = await c.pedir()
    if (!url.ok) throw new Error(`cupom url recusado: ${url.erro}`)
    const original = fotoCupomSintetica()
    expect(c.putAssinado(url.dados.url_upload, original)).toBe(200)

    expect(await c.processar()).toMatchObject({ ok: true, dados: { foto_id: c.fotoId } })
    expect(c.arquivosDe(BUCKET_UPLOAD).get(c.caminho)).toEqual(original)
    expect(c.arquivosDe(BUCKET_FOTOS).has(c.caminho)).toBe(true)
    expect(c.removidos).toEqual([])
  })

  test('o PUT repetido na mesma url_upload depois de processar é recusado (409) e não troca o original', async () => {
    const c = cenario()
    const url = await c.pedir()
    if (!url.ok) throw new Error(`cupom url recusado: ${url.erro}`)
    const original = fotoCupomSintetica()
    c.putAssinado(url.dados.url_upload, original)
    await c.processar()

    expect(c.putAssinado(url.dados.url_upload, jpegMinimo())).toBe(409)
    expect(c.arquivosDe(BUCKET_UPLOAD).get(c.caminho)).toEqual(original)
    // E o mesmo foto_id não é processado de novo (a reserva é uma só).
    expect(await c.processar()).toEqual({ ok: false, erro: 'foto_ja_processada' })
    expect(c.arquivosDe(BUCKET_UPLOAD).size).toBe(1)
  })

  test('recusa e registro recusado também deixam o original para o job (só a foto final sai)', async () => {
    for (const recusa of ['png', 'registro'] as const) {
      const c = cenario(recusa === 'registro' ? recusaSql('upload_not_claimed') : undefined)
      const url = await c.pedir()
      if (!url.ok) throw new Error(`cupom url recusado: ${url.erro}`)
      const bytes = recusa === 'png' ? Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) : jpegMinimo()
      c.putAssinado(url.dados.url_upload, bytes)
      const r = await c.processar()
      expect(r.ok).toBe(false)
      expect(c.arquivosDe(BUCKET_UPLOAD).has(c.caminho)).toBe(true)
      expect(c.removidos.every(({ bucket }) => bucket === BUCKET_FOTOS)).toBe(true)
      expect(c.putAssinado(url.dados.url_upload, jpegMinimo())).toBe(409)
    }
  })
})
