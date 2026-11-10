import { beforeEach, describe, expect, test, vi } from 'vitest'
import { equipe as servicosDaEquipe } from '@baly/core/admin'
import { conta } from '@baly/core/conta'

/**
 * Ações do acesso da equipe (Q1 a Q4, Q7) com `@/lib/servicos` dublado: a entrada vai **campo a campo** (o que o
 * cliente manda a mais não passa), a sessão vai só para os cookies da **equipe** e nunca volta ao cliente, e o
 * `qr_svg` só sai do `iniciarMfa`.
 */
const d = vi.hoisted(() => {
  const chamadas: { area: string; servico: unknown; entrada: unknown }[] = []
  const estado: { resposta: unknown } = { resposta: { ok: true, dados: {} } }
  const chamador = (area: string) => ({
    chamar: (servico: unknown, entrada: unknown) => {
      chamadas.push({ area, servico, entrada })
      return Promise.resolve(estado.resposta)
    },
  })
  return {
    chamadas,
    estado,
    chamador,
    gravarSessao: vi.fn<(area: string, sessao: unknown) => Promise<void>>(() => Promise.resolve()),
    apagarSessao: vi.fn<(area: string) => Promise<void>>(() => Promise.resolve()),
  }
})

vi.mock('@/lib/servicos', async () => {
  const { limpar } = await import('../servicos/limpar.ts')
  return {
    anonimo: () => Promise.resolve(d.chamador('anonimo')),
    equipe: () => Promise.resolve(d.chamador('equipe')),
    participante: () => Promise.resolve(d.chamador('participante')),
    gravarSessao: d.gravarSessao,
    apagarSessao: d.apagarSessao,
    limpar,
  }
})

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { ativar, confirmarMfa, convidar, definirPapel, entrar, entrarTotp, iniciarMfa, reenviarConvite, sair } =
  await import('./equipe.ts')

const SESSAO = {
  access_token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.assinatura',
  refresh_token: 'r',
  expira_em: 1,
}

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData()
  for (const [chave, valor] of Object.entries(campos)) f.set(chave, valor)
  return f
}

beforeEach(() => {
  d.chamadas.length = 0
  d.gravarSessao.mockClear()
  d.apagarSessao.mockClear()
})

describe('entrar (Q1)', () => {
  test('monta e-mail, senha e Turnstile campo a campo; o resto do formulário não passa', async () => {
    d.estado.resposta = { ok: true, dados: { proximo: 'totp', sessao: SESSAO } }
    const r = await entrar(
      formulario({
        email: 'eq@teste.local',
        senha: 'Senha123',
        'cf-turnstile-response': 'tok',
        papel: 'gestao',
        user_id: 'x',
      }),
    )
    expect(d.chamadas).toEqual([
      {
        area: 'anonimo',
        servico: servicosDaEquipe.entrar,
        entrada: { email: 'eq@teste.local', senha: 'Senha123', turnstile: 'tok' },
      },
    ])
    expect(d.gravarSessao).toHaveBeenCalledWith('equipe', SESSAO)
    expect(r).toEqual({ ok: true, dados: { proximo: 'totp' } })
    expect(JSON.stringify(r)).not.toContain('eyJ')
  })

  test('falha: não grava sessão e devolve o erro como veio', async () => {
    d.estado.resposta = { ok: false, erro: 'credenciais_invalidas', mensagem: 'E-mail ou senha incorretos.' }
    const r = await entrar(formulario({ email: 'eq@teste.local', senha: 'x' }))
    expect(d.gravarSessao).not.toHaveBeenCalled()
    expect(r).toEqual({ ok: false, erro: 'credenciais_invalidas', mensagem: 'E-mail ou senha incorretos.' })
  })
})

describe('entrarTotp (Q2)', () => {
  test('usa o chamador da equipe, só o código (sem espaços), e grava a sessão aal2 nos cookies da equipe', async () => {
    d.estado.resposta = { ok: true, dados: { sessao_expira_em: '2026-11-05T20:00:00Z', sessao: SESSAO } }
    const r = await entrarTotp(formulario({ totp: '123 456', email: 'outro@teste.local' }))
    expect(d.chamadas).toEqual([{ area: 'equipe', servico: servicosDaEquipe.entrarTotp, entrada: { totp: '123456' } }])
    expect(d.gravarSessao).toHaveBeenCalledWith('equipe', SESSAO)
    expect(r).toEqual({ ok: true, dados: { sessao_expira_em: '2026-11-05T20:00:00Z' } })
  })
})

describe('MFA (Q3)', () => {
  const qr = 'data:image/svg+xml;utf-8,<svg></svg>'

  test('iniciar: o qr_svg sai (só nesta ação)', async () => {
    d.estado.resposta = { ok: true, dados: { fator_id: 'f', qr_svg: qr } }
    const r = await iniciarMfa()
    expect(d.chamadas[0]).toEqual({
      area: 'equipe',
      servico: servicosDaEquipe.cadastrarTotp,
      entrada: { acao: 'iniciar' },
    })
    expect(r).toEqual({ ok: true, dados: { fator_id: 'f', qr_svg: qr } })
  })

  test('confirmar: fator e código campo a campo; nem sessão nem qr_svg voltam', async () => {
    d.estado.resposta = { ok: true, dados: { mfa_ativo: true, sessao: SESSAO, qr_svg: qr } }
    const r = await confirmarMfa(
      '0b6c7d2e-0000-4000-8000-000000000001',
      formulario({ codigo: '654321', acao: 'iniciar' }),
    )
    expect(d.chamadas[0]?.entrada).toEqual({
      acao: 'confirmar',
      fator_id: '0b6c7d2e-0000-4000-8000-000000000001',
      codigo: '654321',
    })
    expect(d.gravarSessao).toHaveBeenCalledWith('equipe', SESSAO)
    expect(r).toEqual({ ok: true, dados: { mfa_ativo: true } })
  })

  test('confirmar com fator que não é texto: vai vazio (o Zod do serviço recusa)', async () => {
    d.estado.resposta = { ok: false, erro: 'entrada_invalida', mensagem: 'x' }
    await confirmarMfa({ id: 1 }, formulario({ codigo: '1' }))
    expect(d.chamadas[0]?.entrada).toMatchObject({ fator_id: '' })
    expect(d.gravarSessao).not.toHaveBeenCalled()
  })
})

describe('ativar (Q4)', () => {
  test('e-mail, código (só dígitos) e senha; sem Turnstile; sessão aal1 nos cookies da equipe', async () => {
    d.estado.resposta = { ok: true, dados: { proximo: 'cadastrar_totp', sessao: SESSAO } }
    const r = await ativar(formulario({ email: 'eq@teste.local', codigo: '12345-67890', senha: 'Senha123' }))
    expect(d.chamadas).toEqual([
      {
        area: 'anonimo',
        servico: servicosDaEquipe.ativar,
        entrada: { email: 'eq@teste.local', codigo: '1234567890', senha: 'Senha123' },
      },
    ])
    expect(d.gravarSessao).toHaveBeenCalledWith('equipe', SESSAO)
    expect(r).toEqual({ ok: true, dados: { proximo: 'cadastrar_totp' } })
  })
})

describe('sair (Q7)', () => {
  test('encerra no Auth com a sessão da equipe e apaga só os cookies da equipe, mesmo com falha', async () => {
    d.estado.resposta = { ok: false, erro: 'sessao_encerrada', mensagem: 'x' }
    await sair()
    expect(d.chamadas).toEqual([{ area: 'equipe', servico: conta.sair, entrada: {} }])
    expect(d.apagarSessao).toHaveBeenCalledWith('equipe')
    expect(d.apagarSessao).not.toHaveBeenCalledWith('participante')
  })
})

describe('equipe (X2, X3; só gestão)', () => {
  test('convidar: nome, e-mail, CPF só com os dígitos e o papel; nada mais do formulário', async () => {
    d.estado.resposta = { ok: true, dados: { convidado: true, expira_em: 't' } }
    await convidar(
      formulario({
        nome: 'Carla Dias',
        email: 'carla@teste.local',
        cpf: '529.982.247-25',
        papel: 'auditor',
        adm: 'sim',
      }),
    )
    expect(d.chamadas.at(-1)).toEqual({
      area: 'equipe',
      servico: servicosDaEquipe.convidar,
      entrada: { nome: 'Carla Dias', email: 'carla@teste.local', cpf: '52998224725', papel: 'auditor' },
    })
  })

  test('papel: só um da lista fechada; ação "tirar" ou "dar" (qualquer outra coisa vira "dar")', async () => {
    const id = '8f8b1c2e-0000-4000-8000-000000000001'
    await definirPapel(id, 'gestao', 'dar')
    await definirPapel(id, 'gestao', 'tirar')
    await definirPapel(id, 'gestao', 'apagar')
    expect(d.chamadas.map((c) => c.entrada)).toEqual([
      { usuario_id: id, papel: 'gestao', acao: 'dar' },
      { usuario_id: id, papel: 'gestao', acao: 'tirar' },
      { usuario_id: id, papel: 'gestao', acao: 'dar' },
    ])
    expect(d.chamadas.every((c) => c.servico === servicosDaEquipe.definirPapel)).toBe(true)
  })

  test('reenviar convite: só o id da pessoa (texto); nada de e-mail, CPF ou papel', async () => {
    d.estado.resposta = { ok: true, dados: { convidado: true, expira_em: 't' } }
    const id = '8f8b1c2e-0000-4000-8000-000000000002'
    expect(await reenviarConvite(id)).toEqual({ ok: true, dados: { convidado: true, expira_em: 't' } })
    await reenviarConvite({ usuario_id: id, email: 'outra@teste.local' })
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ usuario_id: id }, { usuario_id: '' }])
    expect(d.chamadas.every((c) => c.area === 'equipe' && c.servico === servicosDaEquipe.reenviarConvite)).toBe(true)
  })
})
