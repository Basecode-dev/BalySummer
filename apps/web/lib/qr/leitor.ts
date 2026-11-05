import 'client-only'

/**
 * Leitor do aparelho (contrato K1; skill upload-foto-cupom §1): só o `BarcodeDetector` **nativo** do navegador. Sem
 * ele (Firefox, Safari antigo), a tela oferece "Digitar a chave", que sempre existe; a reserva em WebAssembly
 * (`barcode-detector`) não está instalada nesta fase. O texto lido volta para quem chamou e nunca sai do aparelho.
 */

export type FormatoDoLeitor = 'qr_code' | 'code_128'

export interface Detector {
  detect(fonte: ImageBitmapSource): Promise<readonly { readonly rawValue: string }[]>
}

interface ConstrutorDoDetector {
  new (opcoes: { formats: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

function construtorNativo(): ConstrutorDoDetector | null {
  if (typeof globalThis === 'undefined' || !('BarcodeDetector' in globalThis)) return null
  const valor: unknown = Reflect.get(globalThis, 'BarcodeDetector')
  return typeof valor === 'function' ? (valor as ConstrutorDoDetector) : null
}

/** O detector nativo para o formato, ou `null` se o navegador não lê esse formato. */
export async function criarDetector(formato: FormatoDoLeitor): Promise<Detector | null> {
  const Nativo = construtorNativo()
  if (Nativo === null) return null
  try {
    const formatos = await Nativo.getSupportedFormats()
    return formatos.includes(formato) ? new Nativo({ formats: [formato] }) : null
  } catch {
    return null
  }
}

/**
 * Um detector para os dois documentos de uma vez (o passo 1 do colega tem uma câmera só): o QR do cupom (NFC-e) e o
 * código de barras do DANFE (NF-e), o que o navegador souber ler. Nenhum dos dois → `null`.
 */
export async function criarDetectorDeChave(): Promise<Detector | null> {
  const Nativo = construtorNativo()
  if (Nativo === null) return null
  try {
    const suportados = await Nativo.getSupportedFormats()
    const formatos = (['qr_code', 'code_128'] as const).filter((f) => suportados.includes(f))
    return formatos.length === 0 ? null : new Nativo({ formats: [...formatos] })
  } catch {
    return null
  }
}

/** Lê o código de uma foto (o arquivo fica no aparelho). Nada lido → `null`. */
export async function lerDaImagem(imagem: Blob, detector: Detector): Promise<string | null> {
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(imagem)
    const [primeiro] = await detector.detect(bitmap)
    return primeiro?.rawValue ?? null
  } catch {
    return null
  } finally {
    bitmap?.close()
  }
}

/** Lê do vídeo da câmera a cada ~200 ms até achar um código ou o sinal ser abortado. */
export async function lerDaCamera(
  video: HTMLVideoElement,
  detector: Detector,
  sinal: AbortSignal,
): Promise<string | null> {
  while (!sinal.aborted) {
    if (video.readyState >= 2) {
      try {
        const [primeiro] = await detector.detect(video)
        if (primeiro !== undefined && primeiro.rawValue !== '') return primeiro.rawValue
      } catch {
        // quadro ruim: tenta o próximo
      }
    }
    await new Promise((resolver) => setTimeout(resolver, 200))
  }
  return null
}

/** iPhone com o site instalado: a câmera ao vivo falha (WebKit); a foto do código vira a ação principal. */
export function iphoneInstalado(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  return ios && (nav.standalone === true || matchMedia('(display-mode: standalone)').matches)
}
