import { describe, expect, test } from 'vitest'
import type { ResultadoFoto } from '@baly/core/foto'
import { ARQUIVOS_HOSTIS } from '@baly/core/foto/sintetico'
import { avaliarRecusa, foto } from './foto.ts'
import type { ContextoDeAtaque } from './tipos.ts'

const ctx: ContextoDeAtaque = { raiz: '.', env: {} }

const recusa = (erro: 'foto_tipo_invalido' | 'foto_grande' | 'foto_corrompida'): ResultadoFoto => ({
  ok: false,
  erro,
  motivo: 'photo_unprocessable',
  detalhe: 'truncado',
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

describe('ataques de foto (P-031)', () => {
  const hostis = Object.keys(ARQUIVOS_HOSTIS)

  test('um cenário por arquivo hostil do gerador (29), com id próprio', () => {
    expect(hostis).toHaveLength(29)
    const ids = foto.map((c) => c.id)
    for (const chave of hostis) expect(ids).toContain(`foto-hostil-${chave}`)
    expect(new Set(ids).size).toBe(ids.length)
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
