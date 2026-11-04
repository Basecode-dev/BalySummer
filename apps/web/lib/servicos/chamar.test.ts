import { describe, expect, test, vi } from 'vitest'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { mensagem } from '@baly/core/mensagens'
import type { CodigoErro, Contexto, Dependencias, Resultado, Servico, ServicoPublico } from '@baly/core/nucleo'
import { chamadorQueFalha, chamadorSeguro, criarChamador, criarChamadorPublico, paraResposta } from './chamar.ts'

const CTX: Contexto = { ip: criarIpConfiavel('127.0.0.1'), user_agent: 'teste', aparelho: null }
// Os chamadores só repassam as dependências ao serviço (dublê): nenhuma é usada aqui.
const DEPS = {} as Dependencias

function servicoDuble<S, C extends CodigoErro = never>(resposta: Resultado<S, C>) {
  return vi.fn<Servico<S, C>>(() => Promise.resolve(resposta))
}

describe('chamar (serviço dublê)', () => {
  test('participante/equipe: repassa o token do cookie, o contexto e a entrada como veio', async () => {
    const servico = servicoDuble({ ok: true, dados: { primeiro_nome: 'Ana' } })
    const r = await criarChamador(DEPS, 'token-do-cookie', CTX).chamar(servico, { campo: 1 })
    expect(r).toEqual({ ok: true, dados: { primeiro_nome: 'Ana' } })
    expect(servico).toHaveBeenCalledWith(DEPS, { entrada: { campo: 1 }, token: 'token-do-cookie', ctx: CTX })
  })

  test('sem cookie, o token vai null (o serviço responde nao_autenticado)', async () => {
    const servico = servicoDuble<never>({ ok: false, erro: 'nao_autenticado' })
    const r = await criarChamador(DEPS, null, CTX).chamar(servico, {})
    expect(servico.mock.calls[0]?.[1].token).toBeNull()
    expect(r).toEqual({ ok: false, erro: 'nao_autenticado', mensagem: mensagem('nao_autenticado') })
  })

  test('público: só o contexto, sem token', async () => {
    const servico = vi.fn<ServicoPublico<number>>(() => Promise.resolve({ ok: true, dados: 7 }))
    expect(await criarChamadorPublico(DEPS, CTX).chamar(servico, {})).toEqual({ ok: true, dados: 7 })
    expect(servico).toHaveBeenCalledWith(DEPS, { entrada: {}, ctx: CTX })
  })

  test('serviço que lança (não deveria): erro_interno, sem texto da exceção', async () => {
    const servico = vi.fn<Servico<number>>(() => Promise.reject(new Error('detalhe interno com CPF 123')))
    const r = await criarChamador(DEPS, 't', CTX).chamar(servico, {})
    expect(r).toEqual({ ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') })
    expect(JSON.stringify(r)).not.toContain('CPF')
  })

  test('montagem que lança (ambiente ausente, IP inválido): toda chamada responde erro_interno', async () => {
    const chamador = chamadorSeguro(() => {
      throw new Error('EnvInvalidoError')
    })
    expect(chamador).toBe(chamadorQueFalha)
    expect(await chamador.chamar(servicoDuble({ ok: true, dados: 1 }), {})).toMatchObject({ erro: 'erro_interno' })
  })
})

describe('formato da resposta para a tela', () => {
  test('falha com o texto do contrato; campos com código e texto', () => {
    const r = paraResposta<never, 'cpf_invalido' | 'email_invalido'>({
      ok: false,
      erro: 'entrada_invalida',
      campos: { cpf: 'cpf_invalido', email: 'email_invalido' },
    })
    expect(r).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      mensagem: mensagem('entrada_invalida'),
      campos: {
        cpf: { erro: 'cpf_invalido', mensagem: mensagem('cpf_invalido') },
        email: { erro: 'email_invalido', mensagem: mensagem('email_invalido') },
      },
    })
  })

  test('aguarde_s preenche o {s} do texto e segue na resposta', () => {
    const r = paraResposta<never, 'aguarde_reenvio'>({ ok: false, erro: 'aguarde_reenvio', aguarde_s: 42 })
    expect(r).toEqual({ ok: false, erro: 'aguarde_reenvio', mensagem: 'Reenviar em 42s', aguarde_s: 42 })
  })
})
