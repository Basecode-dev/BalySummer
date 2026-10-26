import { describe, expect, test } from 'vitest'
import { todasRecusadas } from './equipe.ts'
import { semRevelarExistencia, vazados } from './idor.ts'

const recusa = (erro: string) => ({ ok: false, erro })
const aceito = { ok: true }

describe('ataque idor (plano v3 §6, item 3): a mesma recusa para "não existe" e "não é seu"', () => {
  test('protegido: alheio e inexistente com o mesmo código, e o dono consegue', () => {
    const r = recusa('cupom_nao_encontrado')
    expect(semRevelarExistencia(r, r, 'cupom_nao_encontrado', aceito)).toBe(true)
  })

  test('dublê sem a proteção: o serviço entrega o recurso alheio', () => {
    expect(semRevelarExistencia(aceito, recusa('cupom_nao_encontrado'), 'cupom_nao_encontrado', aceito)).toBe(false)
  })

  test('dublê que vaza a existência: "sem permissão" para o alheio, "não encontrado" para o inexistente', () => {
    const vaza = semRevelarExistencia(
      recusa('sem_permissao'),
      recusa('cupom_nao_encontrado'),
      'cupom_nao_encontrado',
      aceito,
    )
    expect(vaza).toBe(false)
  })

  test('recusa geral (nem o dono consegue) não prova nada', () => {
    const r = recusa('cupom_nao_encontrado')
    expect(semRevelarExistencia(r, r, 'cupom_nao_encontrado', r)).toBe(false)
  })

  test('lista do atacante com um id do outro é vazamento', () => {
    expect(vazados([{ id: 1 }, { id: 7 }], [7])).toEqual([7])
    expect(vazados([{ id: 1 }], [7])).toEqual([])
  })

  test('token encerrado: uma resposta aceita reprova; lista vazia de respostas também', () => {
    expect(
      todasRecusadas([recusa('sessao_encerrada'), recusa('tente_novamente')], ['sessao_encerrada', 'tente_novamente']),
    ).toBe(true)
    expect(todasRecusadas([recusa('sessao_encerrada'), aceito], ['sessao_encerrada'])).toBe(false)
    expect(todasRecusadas([recusa('erro_interno')], ['sessao_encerrada'])).toBe(false)
    expect(todasRecusadas([], ['sessao_encerrada'])).toBe(false)
  })
})
