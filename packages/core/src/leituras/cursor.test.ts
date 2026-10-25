import { describe, expect, test } from 'vitest'
import { codificarCursor, decodificarCursor } from './cursor.ts'

const b64 = (texto: string) => Buffer.from(texto).toString('base64url')

describe('S05-V4 cursor opaco {em, id} em base64url', () => {
  test('codifica e decodifica sem perder os microssegundos do banco', () => {
    const posicao = { em: '2026-10-25T14:00:00.123456+00:00', id: 9_007_199_254_740_991 }
    const cursor = codificarCursor(posicao)
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodificarCursor(cursor)).toEqual(posicao)
  })

  test.each([
    ['vazio', ''],
    ['fora do base64url', 'não é cursor!'],
    ['texto que não é JSON', b64('abc')],
    ['lista', b64('["2026-10-25T14:00:00+00:00", 1]')],
    ['nulo', b64('null')],
    ['sem o id', b64('{"em":"2026-10-25T14:00:00+00:00"}')],
    ['campo a mais', b64('{"em":"2026-10-25T14:00:00+00:00","id":1,"user_id":"x"}')],
    ['id zero', b64('{"em":"2026-10-25T14:00:00+00:00","id":0}')],
    ['id negativo', b64('{"em":"2026-10-25T14:00:00+00:00","id":-5}')],
    ['id decimal', b64('{"em":"2026-10-25T14:00:00+00:00","id":1.5}')],
    ['id em texto', b64('{"em":"2026-10-25T14:00:00+00:00","id":"1"}')],
    ['id além do inteiro seguro', b64('{"em":"2026-10-25T14:00:00+00:00","id":9007199254740993}')],
    ['data fora do formato', b64('{"em":"ontem","id":1}')],
    ['data impossível', b64('{"em":"2026-13-45T99:00:00+00:00","id":1}')],
    ['injeção na data', b64('{"em":"2026-10-25T14:00:00+00:00\' or 1=1--","id":1}')],
    ['JSON fora da forma canônica', b64('{ "em": "2026-10-25T14:00:00+00:00", "id": 1 }')],
    ['ordem trocada', b64('{"id":1,"em":"2026-10-25T14:00:00+00:00"}')],
    ['comprido demais', 'A'.repeat(500)],
  ])('%s → null (entrada_invalida no serviço)', (_caso, cursor) => {
    expect(decodificarCursor(cursor)).toBeNull()
  })
})
