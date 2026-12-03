import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  CODIGO_CERTO,
  CODIGO_ERRADO,
  contexto,
  CPF_LIVRE,
  entradaCriar,
  erroDeSenhaDoAuth,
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

describe('S-29 (P-374): conta confirmada no Auth e sem perfil entra e conclui o cadastro', () => {
  /** Cadastro pendente (o código ainda não foi digitado), feito há 1 h. */
  async function pendente(email = 'ana@teste.local', cpf = CPF_LIVRE) {
    vi.setSystemTime(new Date('2026-10-25T09:00:05-03:00'))
    const r = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar({ email, cpf }), ctx: CTX }))
    if (!r.ok) throw new Error(r.erro)
    vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
    return r.dados.token_cadastro
  }
  /** O estado sem saída, sem dizer como nasceu: o Auth confirmou o e-mail e o perfil não existe. */
  function prender(email = 'ana@teste.local') {
    const u = amb.usuarios.get(email)
    if (u === undefined) throw new Error('usuário ausente')
    u.confirmado = true
    return u.id
  }
  const recuperar = (email: string) =>
    semEsperar(conta.recuperar(amb.deps, { entrada: { email, turnstile: TURNSTILE }, ctx: CTX }))
  const redefinir = (email: string, senha: string) =>
    semEsperar(conta.redefinirSenha(amb.deps, { entrada: { email, codigo: CODIGO_CERTO, senha }, ctx: CTX }))

  test('"Esqueci a senha" antes do código confirma o e-mail; entrar com a senha nova cria o perfil e entra', async () => {
    await pendente()
    await recuperar('ana@teste.local')
    expect(await redefinir('ana@teste.local', 'novaSenha456')).toEqual({ ok: true, dados: {} })
    expect(amb.perfis.size).toBe(0)
    amb.deps.registrarAcesso.mockClear()

    const r = await entrar('ana@teste.local', 'novaSenha456')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.primeiro_nome).toBe('Ana')
    expect(r.dados.sessao.access_token).toMatch(/^acesso-/)
    expect(amb.perfis.size).toBe(1)
    expect(amb.pendentes).toHaveLength(0)
    // Um registro só (Marco Civil), com a rota do login.
    expect(amb.deps.registrarAcesso).toHaveBeenCalledTimes(1)
    expect(amb.deps.registrarAcesso).toHaveBeenLastCalledWith(expect.anything(), CTX, 'conta.entrar')
    // A sessão devolvida continua viva: o resumo responde.
    expect((await conta.resumo(amb.deps, { entrada: {}, token: r.dados.sessao.access_token, ctx: CTX })).ok).toBe(true)
  })

  test('falha entre o verifyOtp e o create_profile (trava de 2 s): entrar com a senha do cadastro conclui', async () => {
    const token = await pendente()
    const original = amb.deps.sql.rpc.getMockImplementation()
    if (original === undefined) throw new Error('rpc sem implementação')
    let travou = false
    amb.deps.sql.rpc.mockImplementation((funcao, args) => {
      if (funcao === 'create_profile' && !travou) {
        travou = true
        return Promise.resolve({ data: null, error: { code: '55P03', message: 'lock timeout' } })
      }
      return original(funcao, args)
    })
    const confirmado = await semEsperar(
      conta.confirmar(amb.deps, { entrada: { token_cadastro: token, codigo: CODIGO_CERTO }, ctx: CTX }),
    )
    expect(confirmado).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(amb.usuarios.get('ana@teste.local')?.confirmado).toBe(true)
    expect(amb.perfis.size).toBe(0)

    const r = await entrar('ana@teste.local', SENHA)
    expect(r.ok).toBe(true)
    expect(amb.perfis.size).toBe(1)
  })

  test('senha errada na conta presa: credenciais_invalidas, sem tocar no pendente nem no perfil', async () => {
    await pendente()
    prender()
    amb.chamadasSql.length = 0
    expect(await entrar('ana@teste.local', 'errada123')).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect(amb.funcoesChamadas()).not.toContain('signup_pending_get')
    expect(amb.funcoesChamadas()).not.toContain('create_profile')
    expect(amb.perfis.size).toBe(0)
  })

  test('pendente vencido (24 h): credenciais_invalidas, sessão encerrada e ninguém apagado (quem apaga é o job)', async () => {
    await pendente()
    prender()
    vi.setSystemTime(new Date('2026-10-26T09:30:05-03:00'))
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect(amb.auth.admin.signOut).toHaveBeenLastCalledWith(expect.stringMatching(/^acesso-/), 'local')
    expect(amb.auth.admin.deleteUser).not.toHaveBeenCalled()
    expect(amb.usuarios.has('ana@teste.local')).toBe(true)
    expect(amb.perfis.size).toBe(0)
  })

  test('conta da equipe com pendente: credenciais_invalidas, como hoje; nada é apagado nem vira participante', async () => {
    await pendente()
    amb.papeis.add(prender())
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect(amb.auth.admin.signOut).toHaveBeenLastCalledWith(expect.stringMatching(/^acesso-/), 'local')
    expect(amb.auth.admin.deleteUser).not.toHaveBeenCalled()
    expect(amb.perfis.size).toBe(0)
  })

  test('CPF confirmado por outra pessoa enquanto estava presa: cadastro_nao_concluido e o usuário sai do Auth', async () => {
    await pendente()
    const uid = prender()
    const outra = await semEsperar(
      conta.criar(amb.deps, { entrada: entradaCriar({ email: 'bia@teste.local' }), ctx: CTX }),
    )
    if (!outra.ok) throw new Error(outra.erro)
    const confirmada = await semEsperar(
      conta.confirmar(amb.deps, {
        entrada: { token_cadastro: outra.dados.token_cadastro, codigo: CODIGO_CERTO },
        ctx: CTX,
      }),
    )
    expect(confirmada.ok).toBe(true)

    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'cadastro_nao_concluido' })
    expect(amb.auth.admin.deleteUser).toHaveBeenLastCalledWith(uid)
    expect(amb.usuarios.has('ana@teste.local')).toBe(false)
    expect(amb.perfis.size).toBe(1)
  })

  test('cadastro antecipado + recuperação recusada (senha vazada): a senha de quem fez o cadastro deixa de valer', async () => {
    // Outra pessoa fez o cadastro com o e-mail da Ana e a senha dela (SENHA). A Ana usa o "Esqueci a senha": o código
    // confirma o e-mail no Auth, mas a senha nova é recusada. Sem a correção, o login com SENHA concluiria o cadastro.
    await pendente()
    await recuperar('ana@teste.local')
    amb.controle.erroNoUpdate = erroDeSenhaDoAuth(['pwned'])
    expect(await redefinir('ana@teste.local', 'Password123')).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_vazada' },
    })
    expect(amb.usuarios.get('ana@teste.local')?.confirmado).toBe(true)
    expect(amb.usuarios.get('ana@teste.local')?.senha).not.toBe(SENHA)
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'credenciais_invalidas' })
    expect(amb.perfis.size).toBe(0)

    // A dona da caixa pede outro código e escolhe uma senha aceita: entra e conclui.
    vi.setSystemTime(new Date('2026-10-25T10:05:05-03:00'))
    await recuperar('ana@teste.local')
    expect(await redefinir('ana@teste.local', 'novaSenha456')).toEqual({ ok: true, dados: {} })
    expect((await entrar('ana@teste.local', 'novaSenha456')).ok).toBe(true)
    expect(amb.perfis.size).toBe(1)
  })

  test('exceção no meio da conclusão (pendente que não decifra): erro_interno e a sessão do login encerrada', async () => {
    await pendente()
    prender()
    const original = amb.deps.sql.rpc.getMockImplementation()
    if (original === undefined) throw new Error('rpc sem implementação')
    amb.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'signup_pending_get'
        ? Promise.resolve({ data: { ok: true, dados_enc: 'v1:AAAA:AAAA:AAAA', cpf_hash: 'f'.repeat(64) }, error: null })
        : original(funcao, args),
    )
    amb.auth.admin.signOut.mockClear()
    expect(await entrar('ana@teste.local', SENHA)).toEqual({ ok: false, erro: 'erro_interno' })
    expect(amb.auth.admin.signOut).toHaveBeenCalledWith(expect.stringMatching(/^acesso-/), 'local')
    expect(amb.perfis.size).toBe(0)
  })

  test('quem não sabe a senha não vê diferença: conta presa e conta inexistente respondem igual e no mesmo tempo', async () => {
    await pendente()
    prender()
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

  test('S-29: senha vazada (HIBP) → senha_vazada; outro motivo do Auth → senha_fraca; a senha antiga fica', async () => {
    await contaPronta()
    await recuperar('ana@teste.local')
    amb.controle.erroNoUpdate = erroDeSenhaDoAuth(['pwned'])
    expect(await redefinir('ana@teste.local', CODIGO_CERTO)).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_vazada' },
    })
    vi.setSystemTime(new Date('2026-10-25T10:05:05-03:00'))
    await recuperar('ana@teste.local')
    amb.controle.erroNoUpdate = erroDeSenhaDoAuth(['characters'])
    expect(await redefinir('ana@teste.local', CODIGO_CERTO)).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { senha: 'senha_fraca' },
    })
    expect(amb.usuarios.get('ana@teste.local')?.senha).toBe(SENHA)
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
