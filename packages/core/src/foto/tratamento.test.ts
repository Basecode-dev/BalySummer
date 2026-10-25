import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { sorteioComSemente } from '../nfce/sintetico.ts'
import { FOTO_LADO_MAX, FOTO_MAX_BYTES, tratarFoto, type FotoTratada, type OpcoesFoto } from './index.ts'
import {
  app0Jfif,
  app14Adobe,
  app1ExifComGps,
  ARQUIVOS_HOSTIS,
  comentario,
  concatenar,
  dadosCinza,
  dht,
  dqt,
  fotoCupomSintetica,
  fotoCupomSinteticaLimpa,
  GPS_SINTETICO,
  jpegMinimo,
  LIXO_DEPOIS_DO_EOI,
  MARCADOR,
  marcador,
  montarJpeg,
  segmento,
  sof,
  sos,
} from './sintetico.ts'

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const contem = (bytes: Uint8Array, agulha: Uint8Array | string): boolean =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(
    typeof agulha === 'string' ? Buffer.from(agulha) : Buffer.from(agulha),
  )

function tratada(bytes: Uint8Array, opcoes?: OpcoesFoto): FotoTratada {
  const resultado = tratarFoto(bytes, opcoes)
  if (!resultado.ok) throw new Error(`foto recusada: ${resultado.erro} (${resultado.detalhe})`)
  return resultado.dados
}

const imagem = (largura = 64, altura = 48): Uint8Array[] => [
  dqt(),
  sof(largura, altura),
  dht(),
  sos(),
  dadosCinza(largura, altura),
]

describe('JPEG mínimo', () => {
  test('passa como está, com largura e altura lidas do SOF', () => {
    const original = jpegMinimo({ largura: 640, altura: 480 })
    const dados = tratada(original)
    expect(dados).toMatchObject({ largura: 640, altura: 480, bytesOriginal: original.length, segmentosRemovidos: 0 })
    expect(dados.bytes).toEqual(original)
    expect(dados.bytesFinal).toBe(original.length)
  })
})

describe('S03-V3 metadados removidos; APP0, APP14 e a imagem ficam', () => {
  test('APP1 (EXIF com GPS e XMP), APP2, APP13, APP15 e COM saem; o resto fica igual e na mesma ordem', () => {
    const dados = tratada(fotoCupomSintetica())
    expect(dados.bytes).toEqual(fotoCupomSinteticaLimpa())
    expect(dados.segmentosRemovidos).toBe(6)
    expect(dados.bytesFinal).toBeLessThan(dados.bytesOriginal)
    expect({ largura: dados.largura, altura: dados.altura }).toEqual({ largura: 600, altura: 1200 })
  })

  test('nenhum Exif, GPS, XMP, ICC, Photoshop ou comentário no final', () => {
    const original = fotoCupomSintetica()
    const final = tratada(original).bytes
    for (const agulha of [
      'Exif',
      'GPS',
      'xmpmeta',
      'ICC_PROFILE',
      'Photoshop',
      'cupom-sintetico',
      'aplicativo-inventado',
    ]) {
      expect(contem(original, agulha)).toBe(true)
      expect(contem(final, agulha)).toBe(false)
    }
    expect(contem(original, GPS_SINTETICO)).toBe(true)
    expect(contem(final, GPS_SINTETICO)).toBe(false)
  })

  const removidos = [
    ...Array.from({ length: 13 }, (_v, i) => [`APP${String(i + 1)}`, 0xe1 + i] as const),
    ['APP15', MARCADOR.APP15],
    ['COM', MARCADOR.COM],
  ] as const
  test.each(removidos)('%s sozinho sai', (_nome, codigo) => {
    const original = montarJpeg([app0Jfif(), segmento(codigo, `metadado-${String(codigo)}`), ...imagem()])
    const dados = tratada(original)
    expect(dados.bytes).toEqual(jpegMinimo())
    expect(dados.segmentosRemovidos).toBe(1)
  })

  test('APP0 e APP14 ficam, onde estiverem', () => {
    const original = montarJpeg([app14Adobe(), app0Jfif(), ...imagem(), app14Adobe()])
    expect(tratada(original).bytes).toEqual(original)
  })

  test('entre dois SOS (JPEG progressivo) e logo antes do EOI também saem', () => {
    const dadosA = Uint8Array.of(0x12, 0x34, 0x56)
    const dadosB = Uint8Array.of(0x78, 0x9a)
    const comMetadados = montarJpeg([
      app0Jfif(),
      dqt(),
      sof(800, 600, { codigo: MARCADOR.SOF2 }),
      dht(),
      sos(),
      dadosA,
      app1ExifComGps(),
      comentario('entre as varreduras'),
      dht(),
      sos(),
      dadosB,
      segmento(MARCADOR.APP15, 'no fim'),
    ])
    const esperado = montarJpeg([
      app0Jfif(),
      dqt(),
      sof(800, 600, { codigo: MARCADOR.SOF2 }),
      dht(),
      sos(),
      dadosA,
      dht(),
      sos(),
      dadosB,
    ])
    const dados = tratada(comMetadados)
    expect(dados.bytes).toEqual(esperado)
    expect(dados.segmentosRemovidos).toBe(3)
    expect({ largura: dados.largura, altura: dados.altura }).toEqual({ largura: 800, altura: 600 })
  })
})

describe('arquivos hostis do gerador', () => {
  const MOTIVO = {
    foto_tipo_invalido: 'photo_not_jpeg',
    foto_grande: 'photo_too_many_pixels',
    foto_corrompida: 'photo_unprocessable',
  } as const
  test.each(Object.entries(ARQUIVOS_HOSTIS))('%s → recusado com o código esperado', (_nome, hostil) => {
    const resultado = tratarFoto(hostil.bytes())
    expect(resultado).toMatchObject({ ok: false, erro: hostil.erro, motivo: MOTIVO[hostil.erro] })
  })
})

describe('S03-V4 outros tipos renomeados para .jpg → foto_tipo_invalido', () => {
  test.each(['png', 'svg', 'pdf', 'texto', 'gif', 'heic'] as const)('%s', (tipo) => {
    expect(tratarFoto(ARQUIVOS_HOSTIS[tipo].bytes())).toStrictEqual({
      ok: false,
      erro: 'foto_tipo_invalido',
      motivo: 'photo_not_jpeg',
      detalhe: 'assinatura',
    })
  })
})

describe('S03-V5 SOF, dimensões e tamanho', () => {
  test('sem SOF → foto_corrompida', () => {
    expect(tratarFoto(ARQUIVOS_HOSTIS.semSof.bytes())).toMatchObject({ erro: 'foto_corrompida', detalhe: 'sem_sof' })
  })

  test('lado de 2.049 px no SOF → foto_grande, na largura e na altura; 2.048 passa', () => {
    expect(FOTO_LADO_MAX).toBe(2048)
    for (const [largura, altura] of [
      [2049, 100],
      [100, 2049],
      [65535, 65535],
    ] as const)
      // Só o cabeçalho diz o tamanho: os dados comprimidos são os de 64 × 48 (o tratamento não decodifica).
      expect(
        tratarFoto(montarJpeg([app0Jfif(), dqt(), sof(largura, altura), dht(), sos(), dadosCinza(64, 48)])),
      ).toStrictEqual({
        ok: false,
        erro: 'foto_grande',
        motivo: 'photo_too_many_pixels',
        detalhe: 'lado_grande',
      })
    expect(tratada(jpegMinimo({ largura: 2048, altura: 2048 }))).toMatchObject({ largura: 2048, altura: 2048 })
  })

  test('acima de 3 MB → foto_grande, antes de olhar os bytes', () => {
    expect(FOTO_MAX_BYTES).toBe(3_145_728) // settings.foto_max_bytes
    expect(tratarFoto(new Uint8Array(5 * 1024 * 1024))).toStrictEqual({
      ok: false,
      erro: 'foto_grande',
      motivo: 'photo_too_big',
      detalhe: 'arquivo_grande',
    })
    const original = jpegMinimo()
    expect(tratarFoto(original, { maxBytes: original.length }).ok).toBe(true)
    expect(tratarFoto(original, { maxBytes: original.length - 1 })).toMatchObject({ erro: 'foto_grande' })
  })
})

describe('S03-V6 bytes depois do EOI são cortados', () => {
  test.each([
    ['HTML e ZIP', LIXO_DEPOIS_DO_EOI],
    ['outro JPEG inteiro', jpegMinimo()],
    ['um byte', Uint8Array.of(0x00)],
  ])('%s', (_caso, lixo) => {
    const final = tratada(concatenar(jpegMinimo(), lixo)).bytes
    expect(final).toEqual(jpegMinimo())
    expect([...final.slice(-2)]).toEqual([0xff, 0xd9])
  })

  test('poliglota JPEG + HTML no comentário sai limpo', () => {
    const final = tratada(montarJpeg([app0Jfif(), comentario('<html><script>alert(1)</script>'), ...imagem()])).bytes
    expect(final).toEqual(jpegMinimo())
    expect(contem(final, '<html')).toBe(false)
  })
})

describe('S03-V7 truncado e tamanhos inválidos → foto_corrompida, sem exceção nem laço infinito', () => {
  test('cortado em cada posição possível', () => {
    const inteiro = fotoCupomSintetica({ largura: 64, altura: 48 }).slice(0, -LIXO_DEPOIS_DO_EOI.length)
    for (let tamanho = 0; tamanho < inteiro.length; tamanho++) {
      const resultado = tratarFoto(inteiro.subarray(0, tamanho))
      expect(resultado.ok).toBe(false)
      if (!resultado.ok) expect(resultado.erro).toBe(tamanho < 3 ? 'foto_tipo_invalido' : 'foto_corrompida')
    }
    expect(tratarFoto(inteiro).ok).toBe(true)
  })

  test.each([
    ['segmento com tamanho 0', 'segmentoTamanho0', 'segmento_tamanho'],
    ['segmento com tamanho 1', 'segmentoTamanho1', 'segmento_tamanho'],
    ['segmento além do fim', 'segmentoAlemDoFim', 'segmento_tamanho'],
    ['sem EOI', 'semEoi', 'sem_eoi'],
    ['truncado nos dados', 'truncado', 'sem_eoi'],
  ] as const)('%s', (_caso, nome, detalhe) => {
    expect(tratarFoto(ARQUIVOS_HOSTIS[nome].bytes())).toStrictEqual({
      ok: false,
      erro: 'foto_corrompida',
      motivo: 'photo_unprocessable',
      detalhe,
    })
  })

  test('bytes trocados ao acaso (semente fixa) nunca lançam exceção', () => {
    const base = fotoCupomSintetica({ largura: 64, altura: 48 })
    const sorteio = sorteioComSemente(20261024)
    const erros = new Set(['foto_tipo_invalido', 'foto_grande', 'foto_corrompida'])
    for (let rodada = 0; rodada < 3000; rodada++) {
      const copia = base.slice()
      const trocas = 1 + Math.floor(sorteio() * 4)
      for (let t = 0; t < trocas; t++) copia[Math.floor(sorteio() * copia.length)] = Math.floor(sorteio() * 256)
      const resultado = tratarFoto(copia)
      if (resultado.ok) expect(resultado.dados.bytesFinal).toBeLessThanOrEqual(copia.length)
      else expect(erros.has(resultado.erro)).toBe(true)
    }
  })
})

describe('S03-V8 dados comprimidos', () => {
  test('FF 00 e RST0 a RST7 dentro dos dados não encerram a varredura', () => {
    const dados = Uint8Array.of(0x12, 0xff, 0x00, 0x34, ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((n) => [0xff, 0xd0 + n, n]))
    const original = montarJpeg([app0Jfif(), dqt(), sof(64, 48), dht(), sos(), dados, comentario('depois dos dados')])
    expect(tratada(original).bytes).toEqual(montarJpeg([app0Jfif(), dqt(), sof(64, 48), dht(), sos(), dados]))
  })

  test('preenchimento FF FF antes de um marcador é aceito', () => {
    const original = concatenar(
      marcador(MARCADOR.SOI),
      app0Jfif(),
      [0xff, 0xff],
      dqt(),
      sof(64, 48),
      dht(),
      sos(),
      dadosCinza(64, 48),
      [0xff, 0xff],
      marcador(MARCADOR.EOI),
    )
    expect(tratada(original).bytes).toEqual(original)
  })

  test('JPEG progressivo (vários SOS, com tabelas entre eles) e DRI passam iguais', () => {
    const original = montarJpeg([
      app0Jfif(),
      dqt(),
      segmento(MARCADOR.DRI, [0, 4]),
      sof(1024, 768, { codigo: MARCADOR.SOF2 }),
      dht(),
      sos(),
      Uint8Array.of(1, 2, 3),
      dht(),
      sos(),
      Uint8Array.of(4, 0xff, 0x00, 5),
      sos(),
      Uint8Array.of(6),
    ])
    const dados = tratada(original)
    expect(dados.bytes).toEqual(original)
    expect({ largura: dados.largura, altura: dados.altura }).toEqual({ largura: 1024, altura: 768 })
  })
})

describe('S03-V9 SHA-256 do original e do final', () => {
  test('o do original é o dos bytes recebidos; o do final, o dos bytes devolvidos para gravar', () => {
    const original = fotoCupomSintetica()
    const dados = tratada(original)
    expect(dados.sha256Original).toBe(sha256(original))
    expect(dados.sha256Final).toBe(sha256(dados.bytes))
    expect(dados.sha256Final).toMatch(/^[0-9a-f]{64}$/)
  })

  test('o mesmo arquivo dá o mesmo SHA-256 final', () => {
    expect(tratada(fotoCupomSintetica()).sha256Final).toBe(tratada(fotoCupomSintetica()).sha256Final)
  })

  test('a mesma imagem com outros metadados: final igual, original diferente', () => {
    const comMetadados = tratada(fotoCupomSintetica())
    const limpa = tratada(fotoCupomSinteticaLimpa())
    expect(comMetadados.sha256Final).toBe(limpa.sha256Final)
    expect(comMetadados.sha256Original).not.toBe(limpa.sha256Original)
  })
})

describe('saída segura e tempo linear', () => {
  test('o arquivo final ocupa um buffer só dele: nada do que foi removido sobra no ArrayBuffer', () => {
    const final = tratada(fotoCupomSintetica()).bytes
    expect(final.byteOffset).toBe(0)
    expect(final.buffer.byteLength).toBe(final.byteLength)
    expect(contem(new Uint8Array(final.buffer), 'Exif')).toBe(false)
  })

  test('não altera os bytes recebidos', () => {
    const original = fotoCupomSintetica()
    const copia = original.slice()
    tratada(original)
    expect(original).toEqual(copia)
  })

  test.each([
    ['comentários vazios (removidos)', MARCADOR.COM],
    ['APP0 vazios (mantidos)', MARCADOR.APP0],
  ])('3 MB só de segmentos pequenos: %s', (_caso, codigo) => {
    const miolo = concatenar(...imagem())
    const quantidade = Math.floor((FOTO_MAX_BYTES - miolo.length - 4) / 4)
    const pequenos = new Uint8Array(quantidade * 4)
    for (let i = 0; i < quantidade; i++) pequenos.set([0xff, codigo, 0, 2], i * 4)
    const original = concatenar(marcador(MARCADOR.SOI), pequenos, miolo, marcador(MARCADOR.EOI))
    expect(original.length).toBeLessThanOrEqual(FOTO_MAX_BYTES)
    const inicio = performance.now()
    const dados = tratada(original)
    expect(performance.now() - inicio).toBeLessThan(2000)
    expect(dados.segmentosRemovidos).toBe(codigo === MARCADOR.COM ? quantidade : 0)
  })
})
