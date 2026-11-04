/**
 * Cálculo da compressão da foto (contrato K8; skill upload-foto-cupom §2). Puro e testável: o `prepararFoto` (cliente)
 * desenha no canvas com estas medidas. O servidor não decodifica a imagem e recusa lado maior que 2.048 px
 * (`foto_grande`); aqui o teto é 2.000 px, com folga.
 */

export const LADO_MAXIMO = 2000

/** Qualidades tentadas a cada escala, da melhor para a menor. */
export const QUALIDADES = [0.85, 0.75, 0.65] as const

/** Quanto a escala encolhe quando nenhuma qualidade coube em `max_bytes`. */
export const REDUCAO = 0.8

/** Escalas tentadas (a primeira já limitada ao lado máximo). */
export const TENTATIVAS = 4

/** Teto do contrato (3 MB) quando o servidor ainda não disse o `max_bytes`. */
export const MAX_BYTES_PADRAO = 3 * 1024 * 1024

export interface Medidas {
  readonly largura: number
  readonly altura: number
}

/**
 * Medidas do canvas para a tentativa `n` (0, 1, 2…): o lado maior nunca passa de `ladoMaximo`, a imagem nunca cresce
 * e cada tentativa seguinte encolhe `REDUCAO`. Medidas inválidas → `null` (a tela trata como foto corrompida).
 */
export function medidasDaTentativa(original: Medidas, tentativa = 0, ladoMaximo: number = LADO_MAXIMO): Medidas | null {
  const { largura, altura } = original
  if (!Number.isFinite(largura) || !Number.isFinite(altura) || largura <= 0 || altura <= 0) return null
  if (!Number.isInteger(tentativa) || tentativa < 0) return null
  const escala = Math.min(1, ladoMaximo / Math.max(largura, altura)) * REDUCAO ** tentativa
  return {
    largura: Math.max(1, Math.floor(largura * escala)),
    altura: Math.max(1, Math.floor(altura * escala)),
  }
}

/** A ordem completa das tentativas: cada escala com as três qualidades. */
export function planoDeCompressao(
  original: Medidas,
  ladoMaximo: number = LADO_MAXIMO,
): { medidas: Medidas; qualidade: number }[] {
  const plano: { medidas: Medidas; qualidade: number }[] = []
  for (let t = 0; t < TENTATIVAS; t++) {
    const medidas = medidasDaTentativa(original, t, ladoMaximo)
    if (medidas === null) return []
    for (const qualidade of QUALIDADES) plano.push({ medidas, qualidade })
  }
  return plano
}

/** `max_bytes` utilizável: inteiro positivo, nunca acima do teto do contrato. */
export function limiteDeBytes(maxBytes: number | null | undefined): number {
  if (maxBytes === null || maxBytes === undefined || !Number.isInteger(maxBytes) || maxBytes <= 0) {
    return MAX_BYTES_PADRAO
  }
  return Math.min(maxBytes, MAX_BYTES_PADRAO)
}

/** "3,8 MB", "412 KB": só para a lista de conferências do passo da foto. */
export function formatarBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB'
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`
}
