import 'client-only'
import { LADO_MAXIMO, planoDeCompressao } from './compressao.ts'

/**
 * A foto no aparelho (contrato K8; skill upload-foto-cupom §2): decodifica no navegador, redimensiona (lado maior ≤
 * 2.000 px, nunca um canvas do tamanho original) e regrava em JPEG até caber em `maxBytes`. O canvas não copia EXIF
 * nem GPS e já aplica a orientação. HEIC que o navegador não abre → `foto_tipo_invalido`.
 */

export type FotoPreparada =
  | {
      readonly ok: true
      readonly blob: Blob
      readonly bytesOriginal: number
      readonly largura: number
      readonly altura: number
    }
  | { readonly ok: false; readonly erro: 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida' }

type Fonte = ImageBitmap | HTMLImageElement

async function decodificar(arquivo: Blob): Promise<Fonte | null> {
  try {
    return await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(arquivo)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } catch {
      return null
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

function paraJpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise((resolver) => {
    canvas.toBlob(resolver, 'image/jpeg', qualidade)
  })
}

/**
 * `ladoMaximo`: 2.000 px no cupom (padrão); a foto do brinde usa 1.600 px (brindes_especificacao, o servidor recusa
 * acima disso).
 */
export async function prepararFoto(
  arquivo: File,
  maxBytes: number,
  ladoMaximo: number = LADO_MAXIMO,
): Promise<FotoPreparada> {
  if (arquivo.type !== '' && !arquivo.type.startsWith('image/')) return { ok: false, erro: 'foto_tipo_invalido' }
  const fonte = await decodificar(arquivo)
  if (fonte === null) return { ok: false, erro: 'foto_tipo_invalido' }
  const canvas = document.createElement('canvas')
  try {
    const largura = fonte instanceof HTMLImageElement ? fonte.naturalWidth : fonte.width
    const altura = fonte instanceof HTMLImageElement ? fonte.naturalHeight : fonte.height
    const ctx = canvas.getContext('2d')
    const plano = planoDeCompressao({ largura, altura }, ladoMaximo)
    if (ctx === null || plano.length === 0) return { ok: false, erro: 'foto_corrompida' }
    for (const { medidas, qualidade } of plano) {
      if (canvas.width !== medidas.largura || canvas.height !== medidas.altura) {
        canvas.width = medidas.largura
        canvas.height = medidas.altura
        // Fundo branco: PNG com transparência não vira preto no JPEG.
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height)
      }
      const blob = await paraJpeg(canvas, qualidade)
      if (blob?.type !== 'image/jpeg') return { ok: false, erro: 'foto_corrompida' }
      if (blob.size <= maxBytes) {
        return { ok: true, blob, bytesOriginal: arquivo.size, largura: canvas.width, altura: canvas.height }
      }
    }
    return { ok: false, erro: 'foto_grande' }
  } finally {
    if (!(fonte instanceof HTMLImageElement)) fonte.close()
    // Libera a memória do canvas (Safari).
    canvas.width = 0
    canvas.height = 0
  }
}
