// Dia 5 (plano §6, item 8): fotos hostis contra o tratamento sem decodificar. Cada caso confere o resultado exato (a
// recusa com o código do contrato, o motivo e o ponto da leitura, ou a foto limpa), que nada lança, que o hash final é
// o do arquivo limpo e, nos piores casos de tamanho, que a varredura termina rápido (uma passada, sem laço quadrático).
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { FOTO_MAX_BYTES, limparJpeg, tratarFoto, type ResultadoFoto } from './index.ts'
import {
  app0Jfif,
  ARQUIVOS_HOSTIS,
  concatenar,
  dadosCinza,
  dht,
  dqt,
  FOTOS_LIMPAVEIS,
  GPS_SINTETICO,
  jpegMinimo,
  MAIS_ARQUIVOS_HOSTIS,
  MARCADOR,
  marcador,
  preenchimento,
  sof,
  sos,
} from './sintetico.ts'

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const contem = (bytes: Uint8Array, agulha: Uint8Array | string): boolean =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(
    typeof agulha === 'string' ? Buffer.from(agulha) : Buffer.from(agulha),
  )

/** O tratamento nunca lança: qualquer exceção aqui reprova o caso. */
function tratarSemExcecao(bytes: Uint8Array): ResultadoFoto {
  let resultado: ResultadoFoto | undefined
  expect(() => {
    resultado = tratarFoto(bytes)
  }).not.toThrow()
  if (resultado === undefined) throw new Error('tratarFoto não devolveu resultado')
  return resultado
}

describe('Dia 5 · arquivos hostis recusados com o código, o motivo e o ponto certos', () => {
  test.each(Object.entries(MAIS_ARQUIVOS_HOSTIS))('%s', (_nome, hostil) => {
    expect(tratarSemExcecao(hostil.bytes())).toStrictEqual({
      ok: false,
      erro: hostil.erro,
      motivo: hostil.motivo,
      detalhe: hostil.detalhe,
    })
  })

  test('cada caso pedido no Dia 5 tem um arquivo (o catálogo antigo cobre o resto)', () => {
    const todos = { ...ARQUIVOS_HOSTIS, ...MAIS_ARQUIVOS_HOSTIS }
    for (const nome of [
      'truncadoNoSegmento',
      'truncadoNoSof',
      'segmentoAlemDoFim',
      'segmentoTamanho0',
      'segmentoTamanho1',
      'larguraZero',
      'ladoZero',
      'larguraMaxima',
      'alturaMaxima',
      'trintaMil',
      'segundoSoi',
      'doisSoiNoInicio',
      'doisSof',
      'png',
      'pdf',
      'svg',
      'pngTrintaMil',
      'cincoMb',
    ])
      expect(todos).toHaveProperty(nome)
  })

  test('o arquivo de 5 MB é recusado pelo tamanho, sem olhar os bytes (a estrutura passaria)', () => {
    const cinco = MAIS_ARQUIVOS_HOSTIS.cincoMb.bytes()
    expect(cinco.length).toBeGreaterThan(5 * 1024 * 1024)
    expect(limparJpeg(cinco).ok).toBe(true)
  })

  test('os de lado grande só dizem o tamanho no SOF: os dados comprimidos são de 64 × 48', () => {
    for (const nome of ['larguraMaxima', 'alturaMaxima', 'trintaMil'] as const) {
      expect(MAIS_ARQUIVOS_HOSTIS[nome].bytes().length).toBeLessThan(200)
    }
  })
})

describe('Dia 5 · arquivos hostis que passam limpos, com o hash do arquivo limpo', () => {
  test.each(Object.entries(FOTOS_LIMPAVEIS))('%s', (_nome, caso) => {
    const original = caso.bytes()
    const limpa = caso.limpa()
    const resultado = tratarSemExcecao(original)
    if (!resultado.ok) throw new Error(`recusada: ${resultado.erro} (${resultado.detalhe})`)
    const { dados } = resultado
    expect(dados.bytes).toEqual(limpa)
    expect(dados.segmentosRemovidos).toBe(caso.removidos)
    expect(dados.sha256Final).toBe(sha256(limpa))
    expect(dados.sha256Original).toBe(sha256(original))
    expect(dados.bytesFinal).toBe(limpa.length)
    expect([...dados.bytes.slice(-2)]).toEqual([0xff, MARCADOR.EOI])
    for (const agulha of ['Exif', 'xmpmeta', '<script', '<html', '%PDF'])
      expect(contem(dados.bytes, agulha)).toBe(false)
    expect(contem(dados.bytes, GPS_SINTETICO)).toBe(false)
  })

  test('a miniatura dentro do EXIF sai inteira e não muda as dimensões (vale o SOF da foto, não o dela)', () => {
    const resultado = tratarSemExcecao(FOTOS_LIMPAVEIS.exifComMiniatura.bytes())
    expect(resultado).toMatchObject({ ok: true, dados: { largura: 600, altura: 1200 } })
    if (!resultado.ok) return
    // Um SOI só (o do começo) e um EOI só (o do fim): nada da miniatura sobrou.
    const pares = (a: number, b: number) =>
      resultado.dados.bytes.reduce((n, v, i, t) => n + (v === a && t[i + 1] === b ? 1 : 0), 0)
    expect(pares(0xff, MARCADOR.SOI)).toBe(1)
    expect(pares(0xff, MARCADOR.EOI)).toBe(1)
  })

  test('cortada em cada posição, a foto com miniatura nunca lança nem passa', () => {
    const inteira = FOTOS_LIMPAVEIS.exifComMiniatura.bytes()
    for (let tamanho = 3; tamanho < inteira.length; tamanho++) {
      expect(tratarSemExcecao(inteira.subarray(0, tamanho))).toMatchObject({ ok: false, erro: 'foto_corrompida' })
    }
  })
})

/** Muito acima do esperado (poucas dezenas de ms) e muito abaixo de uma varredura quadrática de 3 MB (horas). */
const TEMPO_MAXIMO_MS = 1500

const miolo = (): Uint8Array => concatenar(app0Jfif(), dqt(), sof(64, 48), dht(), sos())

/** Repete `padrao` até ocupar `espaco` bytes (o resto fica de fora). */
function repetir(padrao: readonly number[], espaco: number): Uint8Array {
  const vezes = Math.floor(espaco / padrao.length)
  const saida = new Uint8Array(vezes * padrao.length)
  for (let i = 0; i < vezes; i++) saida.set(padrao, i * padrao.length)
  return saida
}

/** SOI + cabeçalhos da imagem + `dados` (que completam os 3 MB) + EOI. */
function noLimite(dados: (espaco: number) => Uint8Array): Uint8Array {
  const base = concatenar(marcador(MARCADOR.SOI), miolo())
  return concatenar(base, dados(FOTO_MAX_BYTES - base.length - 2), marcador(MARCADOR.EOI))
}

const imagemAlternada = concatenar(miolo(), dadosCinza(64, 48))
const paresAlternados = Math.floor((FOTO_MAX_BYTES - imagemAlternada.length - 4) / 8)

type Conferir = (resultado: ResultadoFoto, arquivo: Uint8Array) => void
/** Passa igual ao que entrou. `Buffer.compare`: o `toEqual` de 3 MB, byte a byte, levaria dezenas de segundos. */
const passaInteira: Conferir = (r, arquivo) => {
  expect(r.ok).toBe(true)
  if (r.ok) expect(Buffer.compare(r.dados.bytes, arquivo)).toBe(0)
}

const PIORES_CASOS: readonly (readonly [string, () => Uint8Array, Conferir])[] = [
  [
    'APP0 e COM vazios alternados (uma cópia a cada segmento removido)',
    () => {
      const pares = repetir([0xff, MARCADOR.APP0, 0, 2, 0xff, MARCADOR.COM, 0, 2], paresAlternados * 8)
      return concatenar(marcador(MARCADOR.SOI), pares, imagemAlternada, marcador(MARCADOR.EOI))
    },
    (r) => {
      expect(r).toMatchObject({ ok: true, dados: { segmentosRemovidos: paresAlternados } })
    },
  ],
  ['quase 3 MB de FF de preenchimento antes do EOI', () => noLimite((espaco) => preenchimento(espaco)), passaInteira],
  [
    'quase 3 MB de FF de preenchimento sem marcador no fim',
    () => concatenar(marcador(MARCADOR.SOI), app0Jfif(), preenchimento(FOTO_MAX_BYTES - 2 - app0Jfif().length)),
    (r) => {
      expect(r).toStrictEqual({
        ok: false,
        erro: 'foto_corrompida',
        motivo: 'photo_unprocessable',
        detalhe: 'truncado',
      })
    },
  ],
  ['dados comprimidos só de FF 00', () => noLimite((espaco) => repetir([0xff, 0x00], espaco)), passaInteira],
  [
    'dados comprimidos só de marcadores RST',
    () => noLimite((espaco) => repetir([0xff, 0xd0, 0x00, 0xff, 0xd7, 0x00], espaco)),
    passaInteira,
  ],
  [
    'centenas de milhares de varreduras (progressivo)',
    () => noLimite((espaco) => repetir([...sos(), 0x00], espaco)),
    passaInteira,
  ],
  [
    'quase 3 MB de lixo depois do EOI',
    () => {
      const foto = jpegMinimo()
      return concatenar(foto, new Uint8Array(FOTO_MAX_BYTES - foto.length).fill(0xd9))
    },
    (r) => {
      expect(r).toMatchObject({ ok: true, dados: { bytes: jpegMinimo() } })
    },
  ],
]

describe('Dia 5 · pior caso de tamanho termina rápido (tempo linear)', () => {
  test.each(PIORES_CASOS)('%s', (_caso, montar, conferir) => {
    const arquivo = montar()
    expect(arquivo.length).toBeLessThanOrEqual(FOTO_MAX_BYTES)
    expect(arquivo.length).toBeGreaterThan(FOTO_MAX_BYTES - 1024)
    const inicio = performance.now()
    const resultado = tratarSemExcecao(arquivo)
    expect(performance.now() - inicio).toBeLessThan(TEMPO_MAXIMO_MS)
    conferir(resultado, arquivo)
  })
})
