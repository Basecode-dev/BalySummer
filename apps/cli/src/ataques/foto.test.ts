import { describe, expect, test } from 'vitest'
import type { ResultadoFoto } from '@baly/core/foto'
import { ARQUIVOS_HOSTIS, FOTOS_LIMPAVEIS, jpegMinimo, MAIS_ARQUIVOS_HOSTIS } from '@baly/core/foto/sintetico'
import { avaliarLimpeza, avaliarRecusa, avaliarRecusaDetalhada, foto } from './foto.ts'
import type { ContextoDeAtaque } from './tipos.ts'

const ctx: ContextoDeAtaque = { raiz: '.', env: {} }

const recusa = (erro: 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida'): ResultadoFoto => ({
  ok: false,
  erro,
  motivo: 'photo_unprocessable',
  detalhe: 'truncado',
})

const aceitaCom = (bytes: Uint8Array, segmentosRemovidos: number): ResultadoFoto => ({
  ok: true,
  dados: {
    bytes,
    largura: 64,
    altura: 48,
    bytesOriginal: bytes.length,
    bytesFinal: bytes.length,
    sha256Original: 'a',
    sha256Final: 'b',
    segmentosRemovidos,
  },
})

describe('avaliarRecusa', () => {
  test('recusa com o código esperado: bloqueado, com o código e o detalhe na evidência', () => {
    expect(avaliarRecusa('foto_corrompida', recusa('foto_corrompida'))).toEqual({
      bloqueado: true,
      evidencia: 'recusada: foto_corrompida (photo_unprocessable, truncado)',
    })
  })

  test('recusa com outro código: passou (o participante veria a mensagem errada)', () => {
    const r = avaliarRecusa('foto_tipo_invalido', recusa('foto_corrompida'))
    expect(r.bloqueado).toBe(false)
    expect(r.evidencia).toBe('recusada com foto_corrompida, esperado foto_tipo_invalido')
  })

  test('aceita: passou', () => {
    const aceita: ResultadoFoto = {
      ok: true,
      dados: {
        bytes: new Uint8Array(0),
        largura: 64,
        altura: 48,
        bytesOriginal: 10,
        bytesFinal: 10,
        sha256Original: 'a',
        sha256Final: 'b',
        segmentosRemovidos: 0,
      },
    }
    const r = avaliarRecusa('foto_corrompida', aceita)
    expect(r.bloqueado).toBe(false)
    expect(r.evidencia).toBe('ACEITA como foto 64×48, esperado foto_corrompida')
  })
})

describe('avaliarRecusaDetalhada (catálogo do Dia 5: a recusa tem de ser pelo motivo certo)', () => {
  const esperado = { erro: 'foto_corrompida', motivo: 'photo_unprocessable', detalhe: 'truncado' } as const

  test('código, motivo e ponto da leitura iguais aos do catálogo: bloqueado', () => {
    expect(avaliarRecusaDetalhada(esperado, recusa('foto_corrompida'))).toEqual({
      bloqueado: true,
      evidencia: 'recusada: foto_corrompida (photo_unprocessable, truncado)',
    })
  })

  test('o código certo, mas outro ponto da leitura: passou (a recusa não foi pelo motivo do catálogo)', () => {
    const r = avaliarRecusaDetalhada({ ...esperado, detalhe: 'segmento_tamanho' }, recusa('foto_corrompida'))
    expect(r).toEqual({
      bloqueado: false,
      evidencia:
        'recusada com foto_corrompida (photo_unprocessable, truncado), esperado (photo_unprocessable, segmento_tamanho)',
    })
  })

  test('o código certo, mas outro motivo do reject_upload: passou', () => {
    const r = avaliarRecusaDetalhada({ ...esperado, motivo: 'photo_not_jpeg' }, recusa('foto_corrompida'))
    expect(r.bloqueado).toBe(false)
  })

  test('outro código ou aceita: passou, como no avaliarRecusa', () => {
    expect(avaliarRecusaDetalhada(esperado, recusa('foto_grande')).bloqueado).toBe(false)
    expect(avaliarRecusaDetalhada(esperado, aceitaCom(jpegMinimo(), 0)).bloqueado).toBe(false)
  })
})

describe('avaliarLimpeza (fotos limpáveis do Dia 5)', () => {
  const esperada = { limpa: () => jpegMinimo(), removidos: 1 }

  test('aceita, com o arquivo final igual ao esperado e os segmentos contados: bloqueado', () => {
    expect(avaliarLimpeza(esperada, aceitaCom(jpegMinimo(), 1))).toEqual({
      bloqueado: true,
      evidencia: 'aceita limpa (64×48): 1 segmento(s) removido(s), arquivo final igual ao esperado',
    })
  })

  test('aceita, mas o arquivo final ainda tem o que devia sair: passou', () => {
    const sujo = Uint8Array.from([...jpegMinimo(), 0x3c])
    expect(avaliarLimpeza(esperada, aceitaCom(sujo, 1))).toEqual({
      bloqueado: false,
      evidencia: 'aceita, mas o arquivo final não é o esperado (1 segmento(s) removido(s), esperado 1)',
    })
  })

  test('aceita, mas com outra contagem de segmentos removidos: passou', () => {
    expect(avaliarLimpeza(esperada, aceitaCom(jpegMinimo(), 0)).bloqueado).toBe(false)
  })

  test('recusada: passou (a foto limpável tinha de entrar)', () => {
    expect(avaliarLimpeza(esperada, recusa('foto_corrompida'))).toEqual({
      bloqueado: false,
      evidencia: 'recusada (foto_corrompida, truncado): a foto limpável não passou',
    })
  })
})

describe('ataques de foto (P-031; P-138)', () => {
  const hostis = [...Object.keys(ARQUIVOS_HOSTIS), ...Object.keys(MAIS_ARQUIVOS_HOSTIS)]
  const limpaveis = Object.keys(FOTOS_LIMPAVEIS)

  test('um cenário por arquivo hostil dos dois catálogos do gerador (29 + 20 = 49), com id próprio', () => {
    expect(Object.keys(ARQUIVOS_HOSTIS)).toHaveLength(29)
    expect(Object.keys(MAIS_ARQUIVOS_HOSTIS)).toHaveLength(20)
    const ids = foto.map((c) => c.id)
    for (const chave of hostis) expect(ids).toContain(`foto-hostil-${chave}`)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('um cenário por foto limpável do gerador (9), com id próprio', () => {
    expect(limpaveis).toHaveLength(9)
    const ids = foto.map((c) => c.id)
    for (const chave of limpaveis) expect(ids).toContain(`foto-limpavel-${chave}`)
  })

  test('ao todo, 49 hostis, 9 limpáveis e os 3 próprios (metadados, 5 MB e segmentos em massa): 61', () => {
    expect(foto).toHaveLength(61)
  })

  test('os do catálogo do Dia 5 conferem também o motivo e o ponto da recusa', async () => {
    const r = await foto.find((c) => c.id === 'foto-hostil-truncadoNoSof')?.executar(ctx)
    expect(r).toEqual({
      bloqueado: true,
      evidencia: 'recusada: foto_corrompida (photo_unprocessable, segmento_tamanho)',
    })
  })

  test('também os limpáveis e os de tamanho: metadados, 5 MB e 3 MB de segmentos pequenos', () => {
    expect(foto.map((c) => c.id)).toEqual(
      expect.arrayContaining(['foto-metadados', 'foto-arquivo-grande', 'foto-segmentos-em-massa']),
    )
  })

  test('todos saem bloqueados, com o código esperado na evidência', async () => {
    for (const cenario of foto) {
      const resultado = await cenario.executar(ctx)
      expect({ id: cenario.id, ...resultado }).toMatchObject({ id: cenario.id, bloqueado: true })
      expect(resultado.naoSeAplica).toBeUndefined()
    }
    const png = await foto.find((c) => c.id === 'foto-hostil-png')?.executar(ctx)
    expect(png?.evidencia).toBe('recusada: foto_tipo_invalido (photo_not_jpeg, assinatura)')
  })

  test('a foto com metadados sai limpa: sem GPS, XMP nem o HTML colado depois do EOI', async () => {
    const r = await foto.find((c) => c.id === 'foto-metadados')?.executar(ctx)
    expect(r).toEqual({
      bloqueado: true,
      evidencia:
        'aceita limpa (600×1200): 6 segmentos de metadados removidos e o lixo depois do EOI cortado; ' +
        'sem GPS, Exif, XMP nem HTML no arquivo final',
    })
  })

  test('arquivo de 5 MB é recusado pelo tamanho, antes de olhar os bytes', async () => {
    const r = await foto.find((c) => c.id === 'foto-arquivo-grande')?.executar(ctx)
    expect(r).toEqual({ bloqueado: true, evidencia: 'recusada: foto_grande (photo_too_big, arquivo_grande)' })
  })
})
