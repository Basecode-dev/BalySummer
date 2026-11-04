/**
 * PUT da foto direto do navegador na `url_upload` do `cupom url` (contrato K8). **Único lugar** que conhece o formato
 * do envio: corpo cru `image/jpeg`, `x-upsert: false`, sem cookie, sem `Referer` e **sem a chave do Supabase** (a URL
 * assinada já autoriza; a chave publicável não vai ao cliente). A URL é usada uma vez e nunca é guardada nem
 * registrada (nem em erro).
 */

const CAMINHO_DO_UPLOAD = '/storage/v1/object/upload/sign/'
const TEMPO_DO_PUT_MS = 30_000

/**
 * A URL só serve se for do Storage (caminho de upload assinado) em HTTPS, ou em loopback na pilha local do CI. Outra
 * coisa não recebe a foto (a CSP também só deixa conectar ao Supabase do projeto).
 */
export function urlDeUploadValida(url: string): boolean {
  let alvo: URL
  try {
    alvo = new URL(url)
  } catch {
    return false
  }
  if (alvo.username !== '' || alvo.password !== '' || !alvo.pathname.startsWith(CAMINHO_DO_UPLOAD)) return false
  if (alvo.protocol === 'https:') return true
  return alvo.protocol === 'http:' && (alvo.hostname === '127.0.0.1' || alvo.hostname === 'localhost')
}

export interface EnvioDaFoto {
  readonly ok: boolean
  /** Código HTTP da resposta (nunca o corpo, que pode repetir o caminho do arquivo); `null` = sem resposta. */
  readonly status: number | null
}

export async function enviarFoto(urlUpload: string, foto: Blob): Promise<EnvioDaFoto> {
  if (!urlDeUploadValida(urlUpload)) return { ok: false, status: null }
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
