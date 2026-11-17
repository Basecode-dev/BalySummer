import { describe, expect, test } from 'vitest'
import { todasRecusadas } from './equipe.ts'
import { desfechosSoDaLogistica, liberacaoSoPeloTitular, semRevelarExistencia, vazados } from './idor.ts'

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

describe('ataque idor (S-12): papel nos desfechos da logística e a liberação só pelo titular', () => {
  const aguardando = { status: 'disponivel', com_endereco: false, com_celular: false, solicitados: 0, nos_emails: 0 }
  const liberado = { status: 'solicitado', com_endereco: true, com_celular: true, solicitados: 1, nos_emails: 0 }
  const papel = [recusa('mfa_obrigatorio'), recusa('mfa_obrigatorio')]
  const regras = { alheio: recusa('resgate_final'), inexistente: recusa('resgate_nao_encontrado') }

  test('papel: participante barrado; a logística segue as regras do banco; o brinde de A não muda', () => {
    expect(desfechosSoDaLogistica(papel, [regras, regras], aguardando, aguardando)).toBe(true)
    expect(desfechosSoDaLogistica([recusa('sem_permissao')], [regras], aguardando, aguardando)).toBe(true)
  })

  test('dublê sem a barreira de papel: o participante chega ao banco (ou encerra o brinde de A)', () => {
    expect(desfechosSoDaLogistica([recusa('resgate_final')], [regras], aguardando, aguardando)).toBe(false)
    expect(desfechosSoDaLogistica([aceito], [regras], aguardando, aguardando)).toBe(false)
  })

  test('dublê sem a regra do banco: a logística encerra ou reenvia um brinde fora de enviado', () => {
    expect(desfechosSoDaLogistica(papel, [{ ...regras, alheio: aceito }], aguardando, aguardando)).toBe(false)
    const mudou = { ...aguardando, status: 'nao_entregue' }
    expect(desfechosSoDaLogistica(papel, [regras], aguardando, mudou)).toBe(false)
    const comEmail = { ...aguardando, nos_emails: 1 }
    expect(desfechosSoDaLogistica(papel, [regras], aguardando, comEmail)).toBe(false)
  })

  test('inexistente com outro código, ou nenhuma chamada, não prova nada', () => {
    const outro = { ...regras, inexistente: recusa('resgate_final') }
    expect(desfechosSoDaLogistica(papel, [outro], aguardando, aguardando)).toBe(false)
    expect(desfechosSoDaLogistica([], [regras], aguardando, aguardando)).toBe(false)
    expect(desfechosSoDaLogistica(papel, [], aguardando, aguardando)).toBe(false)
  })

  test('liberação protegida: B não libera nada; A libera o dele, uma vez, com as cópias e sem e-mail', () => {
    expect(liberacaoSoPeloTitular({ porB: 0, porA: 1 }, aguardando, liberado)).toBe(true)
  })

  test('dublê sem filtro do titular: o perfil de B libera o brinde de A', () => {
    expect(liberacaoSoPeloTitular({ porB: 1, porA: 0 }, liberado, liberado)).toBe(false)
  })

  test('liberação incompleta, repetida ou com e-mail reprova', () => {
    const liberados = { porB: 0, porA: 1 }
    expect(liberacaoSoPeloTitular(liberados, aguardando, aguardando)).toBe(false)
    expect(liberacaoSoPeloTitular(liberados, aguardando, { ...liberado, com_celular: false })).toBe(false)
    expect(liberacaoSoPeloTitular(liberados, aguardando, { ...liberado, solicitados: 2 })).toBe(false)
    expect(liberacaoSoPeloTitular({ porB: 0, porA: 2 }, aguardando, liberado)).toBe(false)
    expect(liberacaoSoPeloTitular(liberados, aguardando, { ...liberado, nos_emails: 1 })).toBe(false)
  })
})
