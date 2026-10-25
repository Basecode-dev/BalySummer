import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { apagarContaDoRoteiro } from './limpeza.ts'
import type { ContaEncontrada, FonteDeContas } from './limpeza.ts'

const EXECUCAO = 'abcd1234'
const EMAIL = `persona-${EXECUCAO}-roteiro1-0a0b0c@teste.local`
const ID = '11111111-2222-4333-8444-555555555555'
const INICIO = new Date('2026-10-26T12:00:00Z')

function fonteFalsa(conta: ContaEncontrada | null, opcoes: { falharApagar?: boolean; comCupom?: boolean } = {}) {
  const apagadas: string[] = []
  const buscas: string[] = []
  const fonte: FonteDeContas = {
    buscarPorEmail(email) {
      buscas.push(email)
      return Promise.resolve(conta !== null && conta.email === email ? conta : null)
    },
    temCupomOuFoto() {
      return Promise.resolve(opcoes.comCupom === true)
    },
    apagar(id) {
      if (opcoes.falharApagar === true) return Promise.reject(new ErroDeUso('Auth fora do ar'))
      apagadas.push(id)
      return Promise.resolve()
    },
    existe(id) {
      return Promise.resolve(conta?.id === id && !apagadas.includes(id))
    },
  }
  return { fonte, apagadas, buscas }
}

const conta = (parcial: Partial<ContaEncontrada> = {}): ContaEncontrada => ({
  id: ID,
  email: EMAIL,
  criadaEm: new Date('2026-10-26T12:00:05Z'),
  ...parcial,
})

describe('apagarContaDoRoteiro', () => {
  test('apaga a conta da persona e confere que ela sumiu', async () => {
    const falsa = fonteFalsa(conta())
    expect(await apagarContaDoRoteiro(falsa.fonte, EMAIL, EXECUCAO, INICIO)).toEqual({
      ok: true,
      evidencia: 'conta da persona apagada (11111111…)',
    })
    expect(falsa.apagadas).toEqual([ID])
  })

  test('sem conta com o e-mail da persona: nada a apagar, e está tudo certo', async () => {
    const falsa = fonteFalsa(null)
    expect(await apagarContaDoRoteiro(falsa.fonte, EMAIL, EXECUCAO, INICIO)).toEqual({
      ok: true,
      evidencia: 'nenhuma conta com o e-mail da persona: o cadastro não chegou ao Auth',
    })
    expect(falsa.apagadas).toEqual([])
  })

  test.each([
    ['fora do domínio de teste', `persona-${EXECUCAO}-roteiro1@exemplo.com`],
    ['de outra execução', 'persona-ffff0000-roteiro1-0a0b0c@teste.local'],
  ])('nunca procura nem apaga e-mail %s', async (_, email) => {
    const falsa = fonteFalsa(conta({ email }))
    const relatorio = await apagarContaDoRoteiro(falsa.fonte, email, EXECUCAO, INICIO)
    expect(relatorio.ok).toBe(false)
    expect(relatorio.evidencia).toContain('não é da persona desta execução')
    expect(falsa.buscas).toEqual([])
    expect(falsa.apagadas).toEqual([])
  })

  test('não apaga conta criada antes do roteiro começar (com folga para o relógio)', async () => {
    const antiga = fonteFalsa(conta({ criadaEm: new Date('2026-10-26T11:40:00Z') }))
    const relatorio = await apagarContaDoRoteiro(antiga.fonte, EMAIL, EXECUCAO, INICIO)
    expect(relatorio).toEqual({ ok: false, evidencia: 'não apagada: a conta 11111111… é anterior a este roteiro' })
    expect(antiga.apagadas).toEqual([])

    const relogioAtrasado = fonteFalsa(conta({ criadaEm: new Date('2026-10-26T11:57:00Z') }))
    expect((await apagarContaDoRoteiro(relogioAtrasado.fonte, EMAIL, EXECUCAO, INICIO)).ok).toBe(true)
  })

  test('P-076: conta com cupom ou foto fica no dev, com aviso e sem erro; o Auth nem é chamado', async () => {
    const falsa = fonteFalsa(conta(), { comCupom: true, falharApagar: true })
    expect(await apagarContaDoRoteiro(falsa.fonte, EMAIL, EXECUCAO, INICIO)).toEqual({
      ok: true,
      evidencia: 'conta da persona mantida no dev (11111111…): tem cupom ou foto (P-076)',
    })
    expect(falsa.apagadas).toEqual([])
  })

  test('P-076 não abre exceção: conta de outra execução ou anterior ao roteiro continua recusada', async () => {
    const antiga = fonteFalsa(conta({ criadaEm: new Date('2026-10-26T11:40:00Z') }), { comCupom: true })
    expect((await apagarContaDoRoteiro(antiga.fonte, EMAIL, EXECUCAO, INICIO)).ok).toBe(false)
  })

  test('falha ao apagar fica no relatório, sem e-mail, e não lança', async () => {
    const falsa = fonteFalsa(conta(), { falharApagar: true })
    const relatorio = await apagarContaDoRoteiro(falsa.fonte, EMAIL, EXECUCAO, INICIO)
    expect(relatorio).toEqual({ ok: false, evidencia: 'não apagada: 11111111… (Auth fora do ar)' })
    expect(relatorio.evidencia).not.toContain(EMAIL)
  })
})
