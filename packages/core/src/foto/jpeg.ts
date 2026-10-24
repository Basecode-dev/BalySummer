// Limpeza do JPEG do cupom SEM decodificar a imagem (DECISOES-DIA-0 §4, S1): só percorre os marcadores. Os bytes são
// do atacante: todo tamanho lido do arquivo é conferido contra o que resta dele antes de usar, a varredura é uma
// passada só (tempo linear) e nada lança exceção. TypeScript puro, sem dependência.
//
// Fica: APP0 (JFIF), APP14 (Adobe) e os segmentos da imagem (SOF, DHT, DAC, DQT, DRI, DNL, DHP, EXP, SOS e os dados).
// Sai: APP1 a APP13 (EXIF, GPS, XMP, ICC…), APP15 e COM, onde estiverem, e tudo o que vier depois do EOI.
// Recusa: qualquer outro marcador fora dos dados (RST, TEM, segundo SOI, reservados, JPGn). Um JPEG gerado pelo
// navegador nunca os traz, e estrutura desconhecida é recusada em vez de copiada às cegas. Isto tira os metadados de
// câmera e navegador; não impede quem monta o arquivo de esconder bytes nos próprios dados da imagem (sem decodificar,
// não há como), por isso a foto continua sendo servida só como `image/jpeg`, por URL assinada.

export const FOTO_LADO_MAX = 2048

/** Códigos do contrato (§1.3). */
export type ErroFoto = 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida'

/** Motivo para o `reject_upload` (lista fechada da S-03). */
export type MotivoFoto = 'photo_not_jpeg' | 'photo_too_big' | 'photo_too_many_pixels' | 'photo_unprocessable'

/** Onde a leitura parou: para testes e para o registro interno (nunca vai para o participante). */
export type DetalheFoto =
  | 'assinatura'
  | 'arquivo_grande'
  | 'lado_grande'
  | 'marcador_invalido'
  | 'segmento_tamanho'
  | 'truncado'
  | 'sem_eoi'
  | 'sem_sof'
  | 'sem_sos'
  | 'dois_sof'
  | 'sof_depois_do_sos'
  | 'sof_invalido'
  | 'lado_zero'
  | 'sos_antes_do_sof'

export interface FalhaFoto {
  readonly ok: false
  readonly erro: ErroFoto
  readonly motivo: MotivoFoto
  readonly detalhe: DetalheFoto
}

export interface JpegLimpo {
  /** O arquivo final, num buffer só dele (nada do que foi removido sobra no `ArrayBuffer`). */
  readonly bytes: Uint8Array
  readonly largura: number
  readonly altura: number
  readonly segmentosRemovidos: number
}

export type ResultadoLimpeza = { readonly ok: true; readonly dados: JpegLimpo } | FalhaFoto

const MOTIVO: Readonly<Record<ErroFoto, MotivoFoto>> = {
  foto_tipo_invalido: 'photo_not_jpeg',
  foto_grande: 'photo_too_many_pixels',
  foto_corrompida: 'photo_unprocessable',
}

export function falhaFoto(erro: ErroFoto, detalhe: DetalheFoto, motivo: MotivoFoto = MOTIVO[erro]): FalhaFoto {
  return { ok: false, erro, motivo, detalhe }
}

const corrompida = (detalhe: DetalheFoto): FalhaFoto => falhaFoto('foto_corrompida', detalhe)

const EOI = 0xd9
const SOS = 0xda

/** APP1 a APP13, APP15 e COM. */
const ehRemovido = (m: number): boolean => (m >= 0xe1 && m <= 0xed) || m === 0xef || m === 0xfe

/** SOF0 a SOF15, menos DHT (C4), JPG (C8) e DAC (CC). */
const ehSof = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc

/** Segmentos com tamanho que ficam: SOF, DHT, DAC, DQT, DNL, DRI, DHP, EXP, SOS, APP0 e APP14. */
const ehMantido = (m: number): boolean =>
  ehSof(m) || m === 0xc4 || m === 0xcc || (m >= 0xda && m <= 0xdf) || m === 0xe0 || m === 0xee

const ehRst = (m: number): boolean => m >= 0xd0 && m <= 0xd7

/**
 * Assinatura → segmentos (dimensões pelo SOF, metadados fora) → corte no EOI. Não confere o tamanho do arquivo nem
 * calcula hashes: isso é do `tratarFoto`.
 */
export function limparJpeg(original: Uint8Array): ResultadoLimpeza {
  const n = original.length
  // Fora do arquivo = -1: nunca lê além do fim nem devolve `undefined`.
  const b = (k: number): number => original[k] ?? -1
  if (b(0) !== 0xff || b(1) !== 0xd8 || b(2) !== 0xff) return falhaFoto('foto_tipo_invalido', 'assinatura')

  const saida = new Uint8Array(n)
  let tamanhoSaida = 0
  let inicioTrecho = 0 // começo do trecho mantido que ainda não foi copiado para a saída
  const copiarTrecho = (fim: number): void => {
    if (fim > inicioTrecho) {
      saida.set(original.subarray(inicioTrecho, fim), tamanhoSaida)
      tamanhoSaida += fim - inicioTrecho
    }
  }

  let i = 2
  let largura = 0
  let altura = 0
  let viuSof = false
  let viuSos = false
  let removidos = 0

  for (;;) {
    if (i >= n) return corrompida('sem_eoi')
    if (b(i) !== 0xff) return corrompida('marcador_invalido')
    const inicioMarcador = i
    while (b(i + 1) === 0xff) i++ // bytes FF de preenchimento antes do marcador
    const m = b(i + 1)
    if (m < 0) return corrompida('truncado')
    if (m === EOI) {
      copiarTrecho(i + 2) // o que vem depois do EOI é descartado
      break
    }
    if (!ehMantido(m) && !ehRemovido(m)) return corrompida('marcador_invalido')
    if (i + 4 > n) return corrompida('truncado')
    const tamanho = (b(i + 2) << 8) | b(i + 3) // conta os próprios 2 bytes
    const fim = i + 2 + tamanho
    if (tamanho < 2 || fim > n) return corrompida('segmento_tamanho')

    if (ehSof(m)) {
      if (viuSos) return corrompida('sof_depois_do_sos')
      if (viuSof) return corrompida('dois_sof')
      // Precisão (1), altura (2), largura (2), componentes (1, pelo menos um) e 3 bytes por componente.
      if (tamanho < 9 || b(i + 9) === 0 || tamanho !== 8 + 3 * b(i + 9)) return corrompida('sof_invalido')
      altura = (b(i + 5) << 8) | b(i + 6)
      largura = (b(i + 7) << 8) | b(i + 8)
      if (altura === 0 || largura === 0) return corrompida('lado_zero')
      viuSof = true
    }

    if (ehRemovido(m)) {
      copiarTrecho(inicioMarcador)
      inicioTrecho = fim
      removidos++
    }
    i = fim

    if (m === SOS) {
      if (!viuSof) return corrompida('sos_antes_do_sof')
      viuSos = true
      // Dados comprimidos até o próximo marcador: FF 00 (byte FF dos dados) e RST0–RST7 fazem parte deles.
      while (i < n) {
        if (b(i) !== 0xff) {
          i++
          continue
        }
        const seguinte = b(i + 1)
        if (seguinte !== 0x00 && !ehRst(seguinte)) break
        i += 2
      }
    }
  }

  if (!viuSof) return corrompida('sem_sof')
  if (!viuSos) return corrompida('sem_sos')
  if (largura > FOTO_LADO_MAX || altura > FOTO_LADO_MAX) return falhaFoto('foto_grande', 'lado_grande')
  return { ok: true, dados: { bytes: saida.slice(0, tamanhoSaida), largura, altura, segmentosRemovidos: removidos } }
}
