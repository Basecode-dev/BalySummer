import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  CODIGO_CERTO,
  CODIGO_ERRADO,
  contexto,
  entradaCriar,
  montarAmbiente,
  semEsperar,
  SENHA,
  TURNSTILE,
} from './dubles.fixture.ts'
import type { Ambiente } from './dubles.fixture.ts'
import { conta } from './index.ts'

let amb: Ambiente
const CTX = contexto('198.51.100.10')
const OUTRA_FAIXA = contexto('203.0.113.10')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
  amb = montarAmbiente()
})

afterEach(() => {
  vi.useRealTimers()
})

/** Conta confirmada, com perfil (criar → confirmar), feita na véspera para não gastar os contadores do dia. */
async function contaPronta(email = 'ana@teste.local', cpf = '12345678909') {
  vi.setSystemTime(new Date('2026-10-24T10:00:05-03:00'))
  const criado = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar({ email, cpf }), ctx: CTX }))
  if (!criado.ok) throw new Error(criado.erro)
  const confirmado = await semEsperar(
    conta.confirmar(amb.deps, {
      entrada: { token_cadastro: criado.dados.token_cadastro, codigo: CODIGO_CERTO },
      ctx: CTX,
    }),
  )
  if (!confirmado.ok) throw new Error(confirmado.erro)
  vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
  return confirmado.dados.sessao.access_token
}

/** `turnstile: null` = sem o campo (o que um robô mandaria). */
const entrar = (email: string, senha: string, ctx = CTX, turnstile: string | null = TURNSTILE) =>
  semEsperar(conta.entrar(amb.deps, { entrada: { email, senha, ...(turnstile === null ? {} : { turnstile }) }, ctx }))

describe('conta entrar (E1)', () => {
  test('S01-15: sem token do Turnstile → captcha_invalido, sem chamar o Auth', async () => {
    await contaPronta()
    amb.auth.signInWithPassword.mockClear()
    expect(await entrar('ana@teste.local', SENHA, CTX, null)).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  test('caminho feliz: primeiro nome, sessão para o adaptador e registro de acesso (Marco Civil)', async () => {
    await contaPronta()
    const r = await entrar('ana@teste.local', SENHA)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.primeiro_nome).toBe('Ana')
    expect(r.dados.sessao.access_token).toMatch(/^acesso-/)
    expect(amb.deps.registrarAcesso).toHaveBeenLastCalledWith(expect.anything(), CTX, 'conta.entrar')
  })

  test('S01-08: 5 senhas erradas da mesma /24 bloqueiam, até com a senha certa e sem chamar o Auth', async () => {
    await contaPronta()
    const respostas = []
    for (let i = 0; i < 5; i++) respostas.push(await entrar('ana@teste.local', 'errada123'))
    expect(respostas.map((r) => (r.ok ? 'ok' : r.erro))).toEqual([
      'credenciais_invalidas',
      'credenciais_invalidas',
      'credenciais_invalidas',
      'credenciais_invalidas',
      'acesso_bloqueado',
    ])
    amb.auth.signInWithPassword.mockClear()
    const certa = await entrar('ana@teste.local', SENHA, contexto('198.51.100.99'))
    expect(certa).toEqual({ ok: false, erro: 'acesso_bloqueado', aguarde_s: expect.any(Number) as number })
    expect(amb.auth.signInWithPassword).not.toHaveBeenCalled()
    // De outra /24, a senha certa entra: o bloqueio não vira DoS contra a conta.
    expect((await entrar('ana@teste.local', SENHA, OUTRA_FAIXA)).ok).toBe(true)
  })

  test('20 senhas erradas ao mesmo tempo: no máximo 10 chegam ao Auth (a tentativa conta antes, não só a falha)', async () => {
    await contaPronta()
    amb.auth.signInWithPassword.mockClear()
    const respostas = await semEsperar(
      Promise.all(
        Array.from({ length: 20 }, () =>
          conta.entrar(amb.deps, {
            entrada: { email: 'ana@teste.local', senha: 'errada123', turnstile: TURNSTILE },
            ctx: CTX,
          }),
        ),
      ),
    )
    expect(amb.auth.signInWithPassword.mock.calls.length).toBeLessThanOrEqual(10)
    expect(new Set(respostas.map((r) => (r.ok ? 'ok' : r.erro)))).toEqual(
      new Set(['credenciais_invalidas', 'acesso_bloqueado']),
    )
    // De outra /24, a senha certa continua entrando: o teto é por e-mail + faixa.
    expect((await entrar('ana@teste.local', SENHA, OUTRA_FAIXA)).ok).toBe(true)
  })

  test('S01-08: e-mail inexistente bloqueia igual (o contador não revela quem existe)', async () => {
    const respostas = []
    for (let i = 0; i < 6; i++) respostas.push(await entrar('ninguem@teste.local', 'errada123'))
    expect(respostas.map((r) => (r.ok ? 'ok' : r.erro)).slice(-2)).toEqual(['acesso_bloqueado', 'acesso_bloqueado'])
  })

  test('S01-18: 50 falhas na hora para um e-mail, de 10 faixas → aviso no sino do titular; com 49, nenhum', async () => {
    const tentar = async (email: string, rede: string, total: number) => {
      let feitas = 0
      for (let faixa = 0; faixa < 10; faixa++) {
        // 5 por faixa: a 5ª ainda conta como falha (e bloqueia só aquela faixa).
        for (let i = 0; i < 5 && feitas < total; i++, feitas++) {
          await entrar(email, 'errada123', contexto(`${rede}.${String(faixa)}.1`))
        }
      }
    }
    await contaPronta('ana@teste.local')
    await contaPronta('bia@teste.local', '52998224725')
    const idDe = (email: string) => amb.usuarios.get(email)?.id
    const avisosDe = (email: string) => amb.avisos.filter((a) => a.tipo === 'login_tentativas' && a.uid === idDe(email))

    await tentar('bia@teste.local', '192.1', 49)
    expect(avisosDe('bia@teste.local')).toHaveLength(0)
    await tentar('ana@teste.local', '192.0', 50)
    expect(avisosDe('ana@teste.local')).toHaveLength(1)
  })

  test('e-mail não confirmado → credenciais_invalidas (a mesma resposta de senha errada)', async () => {
    await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar(), ctx: CTX }))
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
  })

  test('conta sem perfil (equipe) → credenciais_invalidas e a sessão criada é encerrada', async () => {
    await contaPronta()
    amb.perfis.clear()
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect(amb.auth.admin.signOut).toHaveBeenLastCalledWith(expect.stringMatching(/^acesso-/), 'local')
  })

  test('S01-V9: falha do registro de acesso → tente_novamente e a sessão é encerrada', async () => {
    await contaPronta()
    amb.deps.registrarAcesso.mockResolvedValueOnce(false)
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(amb.auth.admin.signOut).toHaveBeenLastCalledWith(expect.stringMatching(/^acesso-/), 'local')
  })

  test('senha errada e e-mail inexistente: mesma resposta, e nenhuma antes de 1 s', async () => {
    await contaPronta()
    for (const email of ['ana@teste.local', 'ninguem@teste.local']) {
      let pronto = false
      const p = conta.entrar(amb.deps, { entrada: { email, senha: 'errada123', turnstile: TURNSTILE }, ctx: CTX })
      void p.then(() => (pronto = true))
      await vi.advanceTimersByTimeAsync(999)
      expect(pronto).toBe(false)
      await vi.runAllTimersAsync()
      expect(await p).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    }
  })
})

describe('conta recuperar e redefinir-senha (E2, E3)', () => {
  const recuperar = (email: string, turnstile: string | null = TURNSTILE) =>
    semEsperar(
      conta.recuperar(amb.deps, { entrada: { email, ...(turnstile === null ? {} : { turnstile }) }, ctx: CTX }),
    )
  const redefinir = (email: string, codigo: string, senha = 'novaSenha456', ctx = CTX) =>
    semEsperar(conta.redefinirSenha(amb.deps, { entrada: { email, codigo, senha }, ctx }))

  test('S01-09: e-mail inexistente recebe a mesma resposta; sem Turnstile → captcha_invalido', async () => {
    await contaPronta()
    const existe = await recuperar('ana@teste.local')
    vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
    const naoExiste = await recuperar('ninguem@teste.local')
    expect(existe).toEqual(naoExiste)
    expect(existe).toEqual({ ok: true, dados: { reenviar_em: '2026-10-25T13:01:05.000Z' } })
    expect(await recuperar('ana@teste.local', null)).toEqual({ ok: false, erro: 'captcha_invalido' })
  })

  test('S01-09: código certo + senha nova → aviso no sino, sessões antigas encerradas, senha antiga recusada', async () => {
    const antigo = await contaPronta()
    await recuperar('ana@teste.local')
    expect(await redefinir('ana@teste.local', CODIGO_CERTO)).toEqual({ ok: true, dados: {} })
    expect(amb.avisos.some((a) => a.tipo === 'senha_alterada')).toBe(true)
    expect(await conta.resumo(amb.deps, { entrada: {}, token: antigo, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect((await entrar('ana@teste.local', 'novaSenha456', OUTRA_FAIXA)).ok).toBe(true)
  })

  test('redefinir não pede Turnstile; 5 códigos errados → o 6º, mesmo certo, dá codigo_invalidado', async () => {
    await contaPronta()
    await recuperar('ana@teste.local')
    for (let i = 0; i < 5; i++) {
      expect(await redefinir('ana@teste.local', CODIGO_ERRADO)).toEqual({ ok: false, erro: 'codigo_incorreto' })
    }
    expect(await redefinir('ana@teste.local', CODIGO_CERTO)).toEqual({ ok: false, erro: 'codigo_invalidado' })
    expect(amb.deps.turnstile).toHaveBeenCalledTimes(2)
  })

  test('quem queima as tentativas de outra faixa não trava a recuperação do titular (sem Turnstile, sem DoS)', async () => {
    await contaPronta()
    await recuperar('ana@teste.local')
    for (let i = 0; i < 6; i++) await redefinir('ana@teste.local', CODIGO_ERRADO, 'novaSenha456', OUTRA_FAIXA)
    expect(await redefinir('ana@teste.local', CODIGO_CERTO)).toEqual({ ok: true, dados: {} })
  })

  test('conta da equipe: senha nova com menos de 12 caracteres → senha_fraca_equipe, senha antiga intacta', async () => {
    await contaPronta()
    const uid = amb.usuarios.get('ana@teste.local')?.id ?? ''
    amb.papeis.add(uid)
    await recuperar('ana@teste.local')
    // 11 caracteres: vale para o participante (8+), não para a equipe (12+, decisão do responsável de 05/11).
    expect(await redefinir('ana@teste.local', CODIGO_CERTO, 'novaSenha45')).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_fraca_equipe' },
    })
    expect(amb.usuarios.get('ana@teste.local')?.senha).toBe(SENHA)
    expect(amb.auth.admin.updateUserById).not.toHaveBeenCalled()
  })

  test('conta da equipe com 12+ caracteres e participante com 11 redefinem normalmente', async () => {
    await contaPronta()
    await recuperar('ana@teste.local')
    expect(await redefinir('ana@teste.local', CODIGO_CERTO, 'novaSenha45')).toEqual({ ok: true, dados: {} })
    await contaPronta('bia@teste.local', '52998224725')
    amb.papeis.add(amb.usuarios.get('bia@teste.local')?.id ?? '')
    await recuperar('bia@teste.local')
    expect(await redefinir('bia@teste.local', CODIGO_CERTO, 'novaSenha4567')).toEqual({ ok: true, dados: {} })
  })

  test('senha nova fraca → senha_fraca, sem chamar o Auth', async () => {
    amb.auth.verifyOtp.mockClear()
    expect(await redefinir('ana@teste.local', CODIGO_CERTO, 'curta')).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_fraca' },
    })
    expect(amb.auth.verifyOtp).not.toHaveBeenCalled()
  })
})

describe('token recém-emitido que não passa na getClaims: a sessão nova não fica aberta', () => {
  const semGetClaims = () => ({
    ...amb.deps,
    verificarSessao: () => Promise.resolve({ ok: false as const, erro: 'sessao_encerrada' as const }),
  })
  const abertas = () => [...amb.sessoes.values()].filter((s) => s.ativa).length

  test('conta entrar → erro_interno e a sessão do signIn é encerrada', async () => {
    await contaPronta()
    const antes = abertas()
    const r = await semEsperar(
      conta.entrar(semGetClaims(), {
        entrada: { email: 'ana@teste.local', senha: SENHA, turnstile: TURNSTILE },
        ctx: OUTRA_FAIXA,
      }),
    )
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(abertas()).toBe(antes)
  })

  test('conta redefinir-senha → erro_interno e a sessão do código é encerrada', async () => {
    await contaPronta()
    await semEsperar(
      conta.recuperar(amb.deps, { entrada: { email: 'ana@teste.local', turnstile: TURNSTILE }, ctx: CTX }),
    )
    const antes = abertas()
    const r = await conta.redefinirSenha(semGetClaims(), {
      entrada: { email: 'ana@teste.local', codigo: CODIGO_CERTO, senha: 'novaSenha456' },
      ctx: CTX,
    })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(abertas()).toBe(antes)
  })

  test('conta confirmar → erro_interno e a sessão da confirmação é encerrada', async () => {
    const criado = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar(), ctx: CTX }))
    if (!criado.ok) throw new Error(criado.erro)
    const r = await conta.confirmar(semGetClaims(), {
      entrada: { token_cadastro: criado.dados.token_cadastro, codigo: CODIGO_CERTO },
      ctx: CTX,
    })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(abertas()).toBe(0)
  })
})

describe('conta sair (E4)', () => {
  test('S01-10: depois de sair, o access token antigo (ainda no exp) → sessao_encerrada', async () => {
    const token = await contaPronta()
    expect(await conta.sair(amb.deps, { entrada: {}, token, ctx: CTX })).toEqual({ ok: true, dados: {} })
    expect(amb.auth.admin.signOut).toHaveBeenLastCalledWith(token, 'global')
    expect(await conta.resumo(amb.deps, { entrada: {}, token, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
  })

  test('sem sessão → nao_autenticado', async () => {
    expect(await conta.sair(amb.deps, { entrada: {}, token: null, ctx: CTX })).toEqual({
      ok: false,
      erro: 'nao_autenticado',
    })
  })
})
