import { describe, expect, test } from 'vitest'
import { ErroAmbienteNaoPermitido } from '../dev/ambiente.ts'
import { ErroDeUso } from '../saida.ts'
import { campos, inteiro, Rastro, rodarAcao, texto } from './acoes.ts'
import type { Acao, AmbienteDoApp } from './acoes.ts'

// As ações destes testes não usam o ambiente: um objeto vazio basta.
const AMB = {} as AmbienteDoApp
const PEDIDO = { persona: null, dados: {} }

describe('Rastro', () => {
  test('anota cada serviço (nome, ✓/✗, código, tempo) e devolve no formato do --json da CLI', async () => {
    const rastro = new Rastro()
    await rastro.servico('conta.resumo', () => Promise.resolve({ ok: true as const, dados: { saldo: 1 } }))
    const r = await rastro.servico('cupom.enviar', () =>
      Promise.resolve({ ok: false as const, erro: 'limite_excedido' as const, aguarde_s: 30 }),
    )
    const resposta = r.ok ? rastro.sucesso(r.dados) : rastro.falha(r)
    expect(resposta).toMatchObject({ ok: false, erro: 'limite_excedido', aguarde_s: 30 })
    expect(resposta.passos.map((p) => [p.servico, p.ok, p.detalhe])).toEqual([
      ['conta.resumo', true, 'ok'],
      ['cupom.enviar', false, 'limite_excedido'],
    ])
    expect(resposta.ok ? '' : resposta.mensagem).not.toBe('')
  })

  test('entrada_invalida: cada campo com o texto do produto e o código', () => {
    const r = new Rastro().falha({ erro: 'entrada_invalida', campos: { cpf: 'cpf_invalido' } })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(r.ok ? {} : r.campos).toEqual({ cpf: expect.stringMatching(/\(cpf_invalido\)$/) as unknown })
  })
})

describe('rodarAcao', () => {
  const lancar =
    (erro: unknown): Acao =>
    () =>
      Promise.reject(erro instanceof Error ? erro : new Error('x'))

  test('erro de uso vira recusa com a mensagem (feita para o terminal, sem segredo)', async () => {
    const r = await rodarAcao(lancar(new ErroDeUso('Escolha ou crie um participante primeiro.')), AMB, PEDIDO)
    expect(r).toMatchObject({ ok: false, erro: 'uso', mensagem: 'Escolha ou crie um participante primeiro.' })
  })

  test('atalho de dev fora do dev vira ambiente_nao_permitido', async () => {
    const r = await rodarAcao(lancar(new ErroAmbienteNaoPermitido('outro projeto')), AMB, PEDIDO)
    expect(r).toMatchObject({ ok: false, erro: 'ambiente_nao_permitido' })
  })

  test('erro inesperado: só o tipo, nunca a mensagem (que pode carregar dados)', async () => {
    let visto: unknown
    const r = await rodarAcao(lancar(new TypeError('cpf 12345678909 no meio')), AMB, PEDIDO, (e) => {
      visto = e
    })
    expect(r).toMatchObject({ ok: false, erro: 'erro_inesperado' })
    expect(JSON.stringify(r)).not.toContain('12345678909')
    expect(visto).toBeInstanceOf(TypeError)
  })
})

describe('leitura dos dados do pedido', () => {
  test('texto: obrigatório ou opcional; nunca outro tipo nem gigante', () => {
    expect(texto({ a: 'x' }, 'a')).toBe('x')
    expect(texto({}, 'a', false)).toBeUndefined()
    expect(() => texto({}, 'a')).toThrow(ErroDeUso)
    expect(() => texto({ a: 1 }, 'a')).toThrow(ErroDeUso)
    expect(() => texto({ a: 'x'.repeat(501) }, 'a')).toThrow(ErroDeUso)
  })

  test('inteiro: número ou texto de dígitos; nada de negativo, fração ou texto', () => {
    expect(inteiro({ id: 7 }, 'id')).toBe(7)
    expect(inteiro({ id: '12547' }, 'id')).toBe(12547)
    for (const id of [-1, 1.5, 'C-1', '', null]) expect(() => inteiro({ id }, 'id')).toThrow(ErroDeUso)
  })

  test('campos: só os pedidos (o esquema estrito do serviço recusa o resto)', () => {
    expect(campos({ sku: 'trad', qtd: 2, pontos: 999 }, ['sku', 'qtd'])).toEqual({ sku: 'trad', qtd: 2 })
  })
})
