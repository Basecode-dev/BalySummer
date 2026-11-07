import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { equipe } from '@baly/core/admin'
import type { CodigoErro, Resultado } from '@baly/core/nucleo'
import {
  contexto,
  montarEquipe,
  QR_SVG,
  SEGREDO_TOTP,
  TOTP_CERTO,
} from '../../../../packages/core/src/admin/dubles.fixture.ts'
import { ErroAmbienteNaoPermitido } from '../dev/ambiente.ts'
import { comGuardaDoDev } from './adminCli.ts'
import { imprimirResultado } from './contaCli.ts'

/** Tudo o que a CLI escreveu no terminal (stdout e stderr). */
let escrito = ''
beforeEach(() => {
  escrito = ''
  const capturar = (texto: string | Uint8Array) => {
    escrito += String(texto)
    return true
  }
  vi.spyOn(process.stdout, 'write').mockImplementation(capturar)
  vi.spyOn(process.stderr, 'write').mockImplementation(capturar)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const CPF_CONVIDADO = '39053344705'
const CPF_COM_MASCARA = /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * S02-V4: nada de URI otpauth, SVG, base32 longo (segredo TOTP) nem CPF completo. Na busca do CPF, os UUIDs saem antes:
 * um id aleatório pode ter 11 dígitos seguidos por acaso e não é CPF (as outras checagens leem o texto inteiro).
 */
function semSegredos(texto: string) {
  expect(texto).not.toContain('otpauth://')
  expect(texto).not.toContain('<svg')
  expect(texto).not.toMatch(/[A-Z2-7]{16,}/)
  expect(texto).not.toContain(SEGREDO_TOTP)
  expect(texto.replaceAll(UUID, '<id>')).not.toMatch(CPF_COM_MASCARA)
  expect(texto).not.toContain(CPF_CONVIDADO)
}

describe('saída dos comandos admin (S02-V4)', () => {
  test('a checagem de CPF não confunde um id aleatório com CPF, mas pega o CPF', () => {
    // CI de 07/11: o fator do dublê saiu `…-a34715592329`, com 11 dígitos seguidos, e o teste abaixo falhou por acaso.
    expect(() => {
      semSegredos('{"fator_id":"a5dfa6b7-5c7e-448d-b8ee-a34715592329"}')
    }).not.toThrow()
    expect(() => {
      semSegredos('cpf 123.456.789-09')
    }).toThrow()
    expect(() => {
      semSegredos('id a5dfa6b7-5c7e-448d-b8ee-a34715592329 e cpf 12345678909')
    }).toThrow()
  })

  test('admin mfa, eu e convidar: nem segredo, nem QR, nem CPF, em --json e no texto legível', async () => {
    const eq = montarEquipe()
    const ctx = contexto()
    const gestao = eq.membro('gestao@teste.local', 'gestao')
    const tokenGestao = eq.sessao(gestao, 'aal2')
    const novo = eq.criarUsuario('nova@teste.local')
    eq.papeis.set(novo, {
      papel: 'auditor',
      nome: 'Nova Pessoa',
      cpf_hash: null,
      ativado_em: null,
      revogado_em: null,
      convite_expira_em: new Date(Date.now() + 3600_000).toISOString(),
    })
    const tokenNovo = eq.sessao(novo, 'aal1')

    const iniciado = await equipe.cadastrarTotp(eq.deps, { entrada: { acao: 'iniciar' }, token: tokenNovo, ctx })
    if (!iniciado.ok || !('fator_id' in iniciado.dados)) throw new Error('iniciar')
    expect(iniciado.dados.qr_svg).toBe(QR_SVG)
    const confirmado = await equipe.cadastrarTotp(eq.deps, {
      entrada: { acao: 'confirmar', fator_id: iniciado.dados.fator_id, codigo: TOTP_CERTO },
      token: tokenNovo,
      ctx,
    })
    const eu = await equipe.eu(eq.deps, { entrada: {}, token: tokenGestao, ctx })
    const convite = await equipe.convidar(eq.deps, {
      entrada: { email: 'outra@teste.local', cpf: CPF_CONVIDADO, nome: 'Outra Pessoa', papel: 'logistica' },
      token: tokenGestao,
      ctx,
    })
    const resultados: Resultado<unknown, CodigoErro>[] = [iniciado, confirmado, eu, convite]
    for (const r of resultados) {
      expect(r.ok).toBe(true)
      for (const json of [true, false]) imprimirResultado(r, json, (d) => JSON.stringify(d))
    }
    semSegredos(escrito)
    expect(escrito).toContain(iniciado.dados.fator_id)
    expect(escrito).not.toContain('access_token')
  })

  test('S02-08: recusa de atalho do dev sai como ambiente_nao_permitido, também no --json', async () => {
    const codigo = await comGuardaDoDev(true, () => {
      throw new ErroAmbienteNaoPermitido('conta sem origem teste')
    })
    expect(codigo).toBe(1)
    expect(JSON.parse(escrito)).toEqual({
      ok: false,
      erro: 'ambiente_nao_permitido',
      mensagem: 'Comando de teste: só no projeto de desenvolvimento.',
    })
  })
})
