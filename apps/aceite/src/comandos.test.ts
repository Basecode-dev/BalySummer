import { describe, expect, test } from 'vitest'
import { equivalente, idsDosComandos, montarChamada } from './comandos.ts'
import type { Montagem } from './comandos.ts'

function montado(pedido: unknown): Extract<Montagem, { ok: true }> {
  const m = montarChamada(pedido)
  if (!m.ok) throw new Error(`esperava montar, veio ${m.erro}`)
  return m
}

const ROTEIROS = ['roteiro-1', 'roteiro-2', 'roteiro-3', 'roteiro-4', 'roteiro-painel']
const ATAQUES = [
  'matriz',
  'fase0',
  'fase1',
  'cupom',
  'leituras',
  'conta',
  'idor',
  'moderacao',
  'painel',
  'corridas',
  'acessos',
  'foto',
].map((fase) => `ataque-${fase}`)

describe('lista branca de comandos', () => {
  test('tem os 5 roteiros e as 12 fases de ataque', () => {
    const ids = idsDosComandos()
    for (const id of [...ROTEIROS, ...ATAQUES]) expect(ids).toContain(id)
  })

  test('cada comando vira uma lista fixa de argumentos da CLI, terminada em --json', () => {
    for (const id of idsDosComandos()) {
      const m = montado(id === 'explorar-cep' ? { id, parametros: { cep: '01001-000' } } : { id })
      expect(m.args.at(-1)).toBe('--json')
      expect(m.args.every((a) => typeof a === 'string' && a !== '')).toBe(true)
      // Nada que um shell interpretaria (o spawn é sem shell, mas a tabela também não traz nada disso).
      expect(m.args.join(' ')).not.toMatch(/[;&|`$<>"'\\]/)
      expect(m.tempoLimiteMs).toBeGreaterThan(0)
      expect(m.tempoLimiteMs).toBeLessThanOrEqual(6 * 60_000)
      expect(m.equivalente).toBe(equivalente(id))
      expect(m.equivalente).toMatch(/^pnpm cli /)
    }
  })

  test('roteiros e ataques montam o comando certo', () => {
    expect(montado({ id: 'roteiro-2' }).args).toEqual(['roteiro', '2', '--json'])
    expect(montado({ id: 'roteiro-painel' }).args).toEqual(['roteiro', 'painel', '--json'])
    expect(montado({ id: 'ataque-matriz' }).args).toEqual(['ataque', 'matriz', '--json'])
    expect(montado({ id: 'ataque-idor' }).args).toEqual(['ataque', 'idor', '--json'])
  })

  test('o modo explorar usa a sessão de rótulo fixo do front e a pasta própria', () => {
    for (const id of idsDosComandos().filter((i) => i.startsWith('explorar-'))) {
      const m = montado(id === 'explorar-cep' ? { id, parametros: { cep: '01001000' } } : { id })
      expect(m.env.BALY_CLI_FRENTE).toBe('aceite')
      const publico = ['explorar-regras', 'explorar-catalogo'].includes(id)
      if (!publico) expect(m.args.join(' ')).toContain('--sessao aceite-participante')
    }
    expect(montado({ id: 'explorar-criar' }).args).toEqual([
      'conta',
      'criar',
      '--persona',
      '--aceite-termos',
      '--sessao',
      'aceite-participante',
      '--json',
    ])
  })

  test.each([
    ['vazio', {}],
    ['nulo', null],
    ['texto solto', 'roteiro-1'],
    ['lista', ['roteiro-1']],
    ['id desconhecido', { id: 'roteiro-9' }],
    ['id com argumento injetado', { id: 'roteiro-1 --json' }],
    ['id com separador de shell', { id: 'roteiro-1;calc' }],
    ['id com quebra de linha', { id: 'roteiro-1\n' }],
    ['id em maiúsculas', { id: 'ROTEIRO-1' }],
    ['id de protótipo', { id: '__proto__' }],
    ['id herdado de Object', { id: 'constructor' }],
    ['id herdado de Object (toString)', { id: 'toString' }],
    ['id numérico', { id: 1 }],
    ['comando da CLI direto', { id: 'db push' }],
  ])('recusa pedido %s', (_rotulo, pedido) => {
    expect(montarChamada(pedido)).toEqual({ ok: false, erro: 'comando_desconhecido' })
  })

  test('recusa argumento extra vindo do navegador', () => {
    expect(montarChamada({ id: 'roteiro-1', args: ['--sessao', 'outra'] })).toEqual({
      ok: false,
      erro: 'parametros_invalidos',
    })
    expect(montarChamada({ id: 'roteiro-1', parametros: { cep: '01001000' } })).toEqual({
      ok: false,
      erro: 'parametros_invalidos',
    })
    expect(montarChamada({ id: 'explorar-cep', parametros: { cep: '01001000', sessao: 'x' } })).toEqual({
      ok: false,
      erro: 'parametros_invalidos',
    })
  })

  test('o CEP é validado antes de virar argumento', () => {
    expect(montado({ id: 'explorar-cep', parametros: { cep: '01001-000' } }).args).toEqual([
      'endereco',
      'cep',
      '01001000',
      '--sessao',
      'aceite-participante',
      '--json',
    ])
    for (const cep of ['01001000 --sessao padrao', '--json', '0100100', '', 123]) {
      expect(montarChamada({ id: 'explorar-cep', parametros: { cep } })).toEqual({ ok: false, erro: 'cep_invalido' })
    }
    expect(montarChamada({ id: 'explorar-cep' })).toEqual({ ok: false, erro: 'cep_invalido' })
  })
})
