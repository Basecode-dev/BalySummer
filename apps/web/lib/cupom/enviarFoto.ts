/**
 * PUT da foto direto do navegador na `url_upload` do `cupom url` (contrato K8). **Único lugar** que conhece o formato
 * do envio: corpo cru `image/jpeg`, `x-upsert: false`, sem cookie, sem `Referer` e **sem a chave do Supabase** (a URL
 * assinada já autoriza; a chave publicável não vai ao cliente). A URL é usada uma vez e nunca é guardada nem
 * registrada (nem em erro).
 */

const CAMINHO_DO_UPLOAD = '/storage/v1/object/upload/sign/'
const TEMPO_DO_PUT_MS = 30_000
const LOOPBACK = new Set(['127.0.0.1', 'localhost'])

/**
 * A URL só serve se for da **origem do Supabase do projeto** (`origemDoProjeto`, que o servidor passa à página: a
 * mesma da CSP), no caminho de upload assinado do Storage, sem credencial na URL. HTTPS sempre; HTTP só em loopback,
 * e o servidor só entrega uma origem de loopback na pilha local do CI. Sem origem conhecida, nada sai (falha fechado).
 */
export function urlDeUploadValida(url: string, origemDoProjeto: string | null): boolean {
  if (origemDoProjeto === null) return false
  let alvo: URL
  let projeto: URL
  try {
    alvo = new URL(url)
    projeto = new URL(origemDoProjeto)
  } catch {
    return false
  }
  // A origem do projeto vem pura (`esquema://host[:porta]`); com caminho ou credencial, não é a que o servidor manda.
  if (projeto.origin !== origemDoProjeto || alvo.origin !== projeto.origin) return false
  if (alvo.username !== '' || alvo.password !== '' || !alvo.pathname.startsWith(CAMINHO_DO_UPLOAD)) return false
  if (alvo.protocol === 'https:') return true
  return alvo.protocol === 'http:' && LOOPBACK.has(alvo.hostname)
}

export interface EnvioDaFoto {
  readonly ok: boolean
  /** Código HTTP da resposta (nunca o corpo, que pode repetir o caminho do arquivo); `null` = sem resposta. */
  readonly status: number | null
}

export async function enviarFoto(urlUpload: string, foto: Blob, origemDoProjeto: string | null): Promise<EnvioDaFoto> {
  if (!urlDeUploadValida(urlUpload, origemDoProjeto)) return { ok: false, status: null }
  try {
    const resposta = await fetch(urlUpload, {
      method: 'PUT',
      body: foto,
      headers: { 'content-type': 'image/jpeg', 'x-upsert': 'false' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TEMPO_DO_PUT_MS),
    })
    // O corpo é descartado sem ler: pode repetir o caminho do arquivo.
    await resposta.body?.cancel().catch(() => undefined)
    return { ok: resposta.ok, status: resposta.status }
  } catch {
    return { ok: false, status: null }
  }
}
