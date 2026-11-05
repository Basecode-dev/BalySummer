/**
 * Fotos do cupom no Storage, com a chave secreta (S-03; skill `upload-foto-cupom` §3 e §4). Buckets privados, criados
 * pela migração `cupom_v2`, sem política para `anon`/`authenticated`: só o servidor lê e grava. O caminho
 * `{uid}/{uuid}.jpg` vem sempre do banco (`uploads_emitidos`), nunca do cliente, e é o mesmo nos dois buckets.
 *
 * Nada aqui lança: toda falha vira `null`, `false` ou um motivo, para que o `cupom processar` sempre consiga registrar
 * a recusa (`reject_upload`) em vez de deixar o upload preso em `processando`.
 */

/** Entrada temporária: o participante envia o JPEG direto para cá, pela URL de upload de uso único. */
export const BUCKET_UPLOAD = 'cupons-upload'
/** Versão final, sem metadados, gravada só pelo `cupom processar`. */
export const BUCKET_FOTOS = 'cupons'

/** O pedaço do `storage` do supabase-js que o armazém usa (o do `dbAdmin` cabe aqui; os testes usam dublês). */
export interface ArquivosDoBucket {
  createSignedUploadUrl(
    caminho: string,
    opcoes?: { upsert: boolean },
  ): Promise<{ data: { signedUrl: string } | null; error: unknown }>
  info(caminho: string): Promise<{ data: { size?: number | undefined } | null; error: unknown }>
  download(caminho: string): PromiseLike<{ data: Blob | null; error: unknown }>
  upload(
    caminho: string,
    corpo: Uint8Array,
    opcoes: { contentType: string; upsert: boolean },
  ): Promise<{ data: unknown; error: unknown }>
  remove(caminhos: string[]): Promise<{ data: unknown; error: unknown }>
}

export interface StorageDoSupabase {
  from(bucket: string): ArquivosDoBucket
}

export interface MetadadosDoOriginal {
  readonly existe: boolean
  /** Tamanho pelos metadados; `null` se o Storage não informou (o download confere de novo). */
  readonly bytes: number | null
}

export type DownloadDoOriginal =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly motivo: 'ausente' | 'grande' | 'indisponivel' }

export interface ArmazemDeFotos {
  /** URL de upload de uso único no `cupons-upload`, sem `upsert`. `null` = Storage indisponível. */
  urlDeUpload(caminho: string): Promise<string | null>
  /** Sem baixar. `null` = Storage indisponível. */
  metadadosDoOriginal(caminho: string): Promise<MetadadosDoOriginal | null>
  baixarOriginal(caminho: string, maxBytes: number): Promise<DownloadDoOriginal>
  /** Grava no `cupons`, sem `upsert` (o mesmo caminho não é gravado duas vezes). */
  gravarFinal(caminho: string, bytes: Uint8Array): Promise<boolean>
  /**
   * Só a foto final de um registro recusado. O original não é apagado aqui (P-108): ocupando o caminho, ele faz a
   * `url_upload` recusar um segundo PUT; quem o apaga é o job `limpar-fotos`, depois de o token do Storage vencer.
   */
  apagarFinal(caminho: string): Promise<boolean>
}

/**
 * O Storage responde "não encontrado" de mais de um jeito (HTTP 404, `statusCode` "404" ou `NoSuchKey`). Também usado
 * pela assinatura da URL de leitura da moderação (`moderacao/fotos.ts`).
 */
export function naoEncontrado(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false
  return (
    ('status' in erro && erro.status === 404) ||
    ('statusCode' in erro && erro.statusCode === '404') ||
    ('code' in erro && erro.code === 'NoSuchKey')
  )
}

async function semExcecao<T>(acao: () => Promise<T>, seFalhar: T): Promise<T> {
  try {
    return await acao()
  } catch {
    return seFalhar
  }
}

export function criarArmazemDeFotos(storage: StorageDoSupabase): ArmazemDeFotos {
  const upload = () => storage.from(BUCKET_UPLOAD)
  const fotos = () => storage.from(BUCKET_FOTOS)

  return {
    urlDeUpload: (caminho) =>
      semExcecao(async () => {
        const { data, error } = await upload().createSignedUploadUrl(caminho, { upsert: false })
        return error === null && data !== null && URL.canParse(data.signedUrl) ? data.signedUrl : null
      }, null),

    metadadosDoOriginal: (caminho) =>
      semExcecao(async () => {
        const { data, error } = await upload().info(caminho)
        if (error !== null) return naoEncontrado(error) ? { existe: false, bytes: null } : null
        const bytes = data?.size
        return { existe: true, bytes: typeof bytes === 'number' && Number.isSafeInteger(bytes) ? bytes : null }
      }, null),

    baixarOriginal: (caminho, maxBytes) =>
      semExcecao<DownloadDoOriginal>(
        async () => {
          const { data, error } = await upload().download(caminho)
          if (error !== null || data === null) {
            return { ok: false, motivo: naoEncontrado(error) ? 'ausente' : 'indisponivel' }
          }
          // Quem limita o que chega a ser baixado é o bucket (3 MB); aqui o tamanho é conferido de novo, antes de copiar.
          if (data.size > maxBytes) return { ok: false, motivo: 'grande' }
          const bytes = new Uint8Array(await data.arrayBuffer())
          return bytes.length > maxBytes ? { ok: false, motivo: 'grande' } : { ok: true, bytes }
        },
        { ok: false, motivo: 'indisponivel' },
      ),

    gravarFinal: (caminho, bytes) =>
      semExcecao(async () => {
        const { error } = await fotos().upload(caminho, bytes, { contentType: 'image/jpeg', upsert: false })
        return error === null
      }, false),

    apagarFinal: (caminho) => semExcecao(async () => (await fotos().remove([caminho])).error === null, false),
  }
}
