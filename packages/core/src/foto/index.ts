// Tratamento da foto do cupom no servidor (`cupom processar`, S-03): tamanho → limpeza do JPEG sem decodificar →
// SHA-256 do original e do final. Só no servidor (usa `node:crypto`); a tela comprime antes de enviar.
import { createHash } from 'node:crypto'
import { falhaFoto, limparJpeg, type FalhaFoto } from './jpeg.ts'

export {
  FOTO_LADO_MAX,
  limparJpeg,
  type DetalheFoto,
  type ErroFoto,
  type FalhaFoto,
  type JpegLimpo,
  type MotivoFoto,
  type ResultadoLimpeza,
} from './jpeg.ts'

/** 3 MB, igual a `settings.foto_max_bytes` e ao limite dos buckets. */
export const FOTO_MAX_BYTES = 3_145_728

export interface OpcoesFoto {
  /** Padrão `FOTO_MAX_BYTES`. O serviço confere antes, pelos metadados do Storage, sem baixar. */
  readonly maxBytes?: number
  /**
   * Lado maior aceito, abaixo do `FOTO_LADO_MAX` (2.048 px) da limpeza: a foto do brinde usa 1.600 px
   * (brindes_especificacao). Acima → `foto_grande` (`photo_too_many_pixels`), lido só do SOF.
   */
  readonly ladoMax?: number
}

export interface FotoTratada {
  /** O que vai para o bucket `cupons`. */
  readonly bytes: Uint8Array
  readonly largura: number
  readonly altura: number
  readonly bytesOriginal: number
  readonly bytesFinal: number
  /** Hex minúsculo; alimenta `foto_repetida` e `reenvio_mesma_foto`. */
  readonly sha256Original: string
  readonly sha256Final: string
  readonly segmentosRemovidos: number
}

export type ResultadoFoto = { readonly ok: true; readonly dados: FotoTratada } | FalhaFoto

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Foto recebida (bytes de `cupons-upload`) → foto final, dimensões e hashes; ou o código da recusa. */
export function tratarFoto(original: Uint8Array, opcoes: OpcoesFoto = {}): ResultadoFoto {
  if (original.length > (opcoes.maxBytes ?? FOTO_MAX_BYTES)) {
    return falhaFoto('foto_grande', 'arquivo_grande', 'photo_too_big')
  }
  const limpo = limparJpeg(original)
  if (!limpo.ok) return limpo
  const { bytes, largura, altura, segmentosRemovidos } = limpo.dados
  const ladoMax = opcoes.ladoMax
  if (ladoMax !== undefined && (largura > ladoMax || altura > ladoMax)) return falhaFoto('foto_grande', 'lado_grande')
  return {
    ok: true,
    dados: {
      bytes,
      largura,
      altura,
      bytesOriginal: original.length,
      bytesFinal: bytes.length,
      sha256Original: sha256(original),
      sha256Final: sha256(bytes),
      segmentosRemovidos,
    },
  }
}
