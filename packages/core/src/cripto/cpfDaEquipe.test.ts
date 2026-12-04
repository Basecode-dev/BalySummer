import { describe, expect, test, vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { CPF_OCULTO, cpfCompletoDaCifra, cpfMascaradoDaCifra } from './cpfDaEquipe.ts'
import { criarCripto } from './index.ts'

/**
 * S-24: a máscara do CPF que a equipe vê (moderação, conferência e a planilha de participantes), num lugar só. O banco
 * devolve o `cpf_enc`; o serviço decifra com o AAD da linha (`profiles.cpf_enc:<id>`), mascara e descarta.
 */

const cripto = criarCripto(envDeTeste())
const DONO = 'bbbbbbbb-0000-4000-8000-000000000002'
const OUTRO = 'bbbbbbbb-0000-4000-8000-000000000009'
const CPF = '52998224725'

function ajuda() {
  const registrar = vi.fn<(detalhe: string) => void>()
  return { ajuda: { cripto: () => cripto, registrar }, registrar }
}

describe('CPF mascarado para a equipe (a partir da cifra da linha)', () => {
  test('decifra com o AAD da linha e devolve só o meio: ***.982.247-**', () => {
    const { ajuda: a, registrar } = ajuda()
    const cifra = cripto.cifrar(CPF, `profiles.cpf_enc:${DONO}`)
    expect(cpfMascaradoDaCifra(a, DONO, cifra)).toBe('***.982.247-**')
    expect(registrar).not.toHaveBeenCalled()
  })

  test('sem CPF cifrado (anonimizado) → oculto, sem registro', () => {
    const { ajuda: a, registrar } = ajuda()
    expect(cpfMascaradoDaCifra(a, DONO, null)).toBe(CPF_OCULTO)
    expect(CPF_OCULTO).toBe('***.***.***-**')
    expect(registrar).not.toHaveBeenCalled()
  })

  test('cifra de outra linha ou corrompida → oculta e registrada, sem o CPF nem a cifra no registro', () => {
    const { ajuda: a, registrar } = ajuda()
    const deOutra = cripto.cifrar(CPF, `profiles.cpf_enc:${OUTRO}`)
    expect(cpfMascaradoDaCifra(a, DONO, deOutra)).toBe(CPF_OCULTO)
    expect(cpfMascaradoDaCifra(a, DONO, 'v1:lixo:lixo:lixo')).toBe(CPF_OCULTO)
    expect(registrar.mock.calls).toEqual([['cpf_enc_nao_abre'], ['cpf_enc_nao_abre']])
    expect(JSON.stringify(registrar.mock.calls)).not.toContain(CPF)
  })

  test('nunca devolve o CPF inteiro, com ou sem pontuação', () => {
    const { ajuda: a } = ajuda()
    const saida = cpfMascaradoDaCifra(a, DONO, cripto.cifrar(CPF, `profiles.cpf_enc:${DONO}`))
    expect(saida).not.toContain(CPF)
    expect(saida).not.toContain('529.982.247-25')
    expect(saida.replace(/\D/g, '')).toHaveLength(6)
  })
})

describe('CPF completo, só na conferência do resgate (NF-e do envio, 04/12)', () => {
  test('decifra com o AAD da linha e formata: 529.982.247-25', () => {
    const { ajuda: a, registrar } = ajuda()
    expect(cpfCompletoDaCifra(a, DONO, cripto.cifrar(CPF, `profiles.cpf_enc:${DONO}`))).toBe('529.982.247-25')
    expect(registrar).not.toHaveBeenCalled()
  })

  test('sem cifra → oculto; cifra de outra linha, corrompida ou com CPF inválido → oculta e registrada, sem o CPF', () => {
    const { ajuda: a, registrar } = ajuda()
    expect(cpfCompletoDaCifra(a, DONO, null)).toBe(CPF_OCULTO)
    expect(cpfCompletoDaCifra(a, DONO, cripto.cifrar(CPF, `profiles.cpf_enc:${OUTRO}`))).toBe(CPF_OCULTO)
    expect(cpfCompletoDaCifra(a, DONO, 'v1:lixo:lixo:lixo')).toBe(CPF_OCULTO)
    expect(cpfCompletoDaCifra(a, DONO, cripto.cifrar('123', `profiles.cpf_enc:${DONO}`))).toBe(CPF_OCULTO)
    expect(registrar.mock.calls).toEqual([['cpf_enc_nao_abre'], ['cpf_enc_nao_abre'], ['cpf_enc_nao_abre']])
    expect(JSON.stringify(registrar.mock.calls)).not.toContain(CPF)
  })
})
