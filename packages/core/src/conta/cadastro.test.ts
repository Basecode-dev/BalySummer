import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirTokenCadastro, selarTokenCadastro } from './token.ts'
import {
  CODIGO_CERTO,
  CODIGO_ERRADO,
  contexto,
  CPF_IMPEDIDO,
  CPF_LIVRE,
  entradaCriar,
  erroDeSenhaDoAuth,
  montarAmbiente,
  semEsperar,
  SENHA,
  TURNSTILE,
} from './dubles.fixture.ts'
import type { Ambiente } from './dubles.fixture.ts'
import { nascidoAte } from './esquemas.ts'
import { conta } from './index.ts'

let amb: Ambiente
const CTX = contexto()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
  amb = montarAmbiente()
})

afterEach(() => {
  vi.useRealTimers()
})

const criar = (extra: Record<string, unknown> = {}, ctx = CTX) =>
  semEsperar(conta.criar(amb.deps, { entrada: entradaCriar(extra), ctx }))

async function tokenDe(extra: Record<string, unknown> = {}): Promise<string> {
  const r = await criar(extra)
  if (!r.ok) throw new Error(`criar falhou: ${r.erro}`)
  return r.dados.token_cadastro
}

const confirmar = (entrada: Record<string, unknown>, ctx = CTX) =>
  semEsperar(conta.confirmar(amb.deps, { entrada, ctx }))

describe('conta criar (C3): Turnstile, CPF impedido e idade antes do Auth', () => {
  test('S01-15: sem token do Turnstile → captcha_invalido, sem nenhuma chamada ao Auth nem ao banco', async () => {
    const r = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar({ turnstile: undefined }), ctx: CTX }))
    expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.auth.signUp).not.toHaveBeenCalled()
    expect(amb.chamadasSql).toEqual([])
  })

  test('S01-17: CPF impedido → cpf_impedido; nenhum usuário no Auth, nenhum pendente', async () => {
    const r = await criar({ cpf: CPF_IMPEDIDO })
    expect(r).toEqual({ ok: false, erro: 'cpf_impedido' })
    expect(amb.auth.signUp).not.toHaveBeenCalled()
    expect(amb.pendentes).toHaveLength(0)
  })

  test('S01-05: 18 anos amanhã (fuso de SP) → menor_de_idade; nada é gravado. 18 anos hoje passa', async () => {
    const hoje = nascidoAte(18)
    const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    const r = await criar({ nascimento: amanha })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { nascimento: 'menor_de_idade' } })
    expect(amb.auth.signUp).not.toHaveBeenCalled()
    expect(amb.chamadasSql).toEqual([])
    expect((await criar({ nascimento: hoje })).ok).toBe(true)
  })

  test('erros por campo com os códigos do contrato', async () => {
    const r = await criar({
      nome: 'Ana',
      cpf: '12345678900',
      email: 'sem-arroba',
      celular: '10987654321',
      senha: 'soletras',
      aceite_termos: false,
    })
    expect(r).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: {
        nome: 'nome_invalido',
        cpf: 'cpf_invalido',
        email: 'email_invalido',
        celular: 'celular_invalido',
        senha: 'senha_fraca',
        aceite_termos: 'aceite_obrigatorio',
      },
    })
  })

  test('limite por faixa de IP: 120 cadastros por minuto (08/11: operadoras móveis dividem o IP, CGNAT)', async () => {
    await criar()
    const doIp = amb.chamadasSql.filter(
      (c) => c.funcao === 'rate_hit_srv' && String(c.args.p_chave).startsWith('cadastro_ip:'),
    )
    expect(doIp.map((c) => [c.args.p_limite, c.args.p_janela])).toEqual([[120, '60 seconds']])
  })

  test('caminho feliz: signUp pela chave secreta, pendente cifrado e resposta com e-mail mascarado', async () => {
    const r = await criar()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados).toEqual({
      email: 'a***@teste.local',
      reenviar_em: '2026-10-25T13:01:05.000Z',
      expira_em: '2026-10-25T13:10:05.000Z',
      token_cadastro: expect.any(String) as string,
    })
    expect(amb.auth.signUp).toHaveBeenCalledWith({ email: 'ana@teste.local', password: 'senhaBoa123' })
    expect(amb.pendentes).toHaveLength(1)
  })

  test('cota de e-mails do Auth esgotada: e-mail novo responde igual ao já confirmado (não vira teste de e-mail)', async () => {
    // Conta confirmada: o Auth não envia nada e devolve o usuário fictício (ok).
    const dona = await tokenDe({ email: 'dona@teste.local' })
    expect((await confirmar({ token_cadastro: dona, codigo: CODIGO_CERTO })).ok).toBe(true)
    vi.setSystemTime(new Date('2026-10-25T11:00:05-03:00'))
    // O dublê só devolve sucesso no tipo; o erro do Auth entra por cima, no formato do supabase-js.
    const cotaEsgotada = {
      data: { user: null, session: null },
      error: { name: 'AuthApiError', status: 429, code: 'over_email_send_rate_limit' },
    }
    amb.auth.signUp.mockResolvedValueOnce(cotaEsgotada as unknown as Awaited<ReturnType<typeof amb.auth.signUp>>)
    const novo = await criar({ email: 'novo@teste.local', cpf: '52998224725' })
    const existente = await criar({ email: 'dona@teste.local', cpf: '52998224725' })
    const forma = (r: typeof novo) => (r.ok ? Object.keys(r.dados).sort().join(',') : r.erro)
    expect(forma(novo)).toBe(forma(existente))
    expect(novo.ok).toBe(true)
    // O incidente fica registrado (sem dado pessoal) e nada é gravado para o e-mail novo.
    expect(amb.deps.falhou).toHaveBeenCalledWith(
      expect.objectContaining({ detalhe: 'signUp: 429 over_email_send_rate_limit' }),
    )
    expect(amb.pendentes.filter((p) => p.email_hash === amb.sinais.hash('email', 'novo@teste.local'))).toHaveLength(0)
  })

  test('S01-V5: dados_enc não contém o CPF nem o nome e só abre com o AAD da própria linha', async () => {
    await criar()
    const [pendente] = amb.pendentes
    if (pendente === undefined) throw new Error('sem pendente')
    expect(pendente.dados_enc).not.toContain(CPF_LIVRE)
    expect(pendente.dados_enc).not.toContain('Ana')
    expect(amb.cripto.decifrar(pendente.dados_enc, `cadastros_pendentes.dados:${pendente.user_id}`)).toContain(
      CPF_LIVRE,
    )
    expect(() => amb.cripto.decifrar(pendente.dados_enc, 'cadastros_pendentes.dados:outro')).toThrow()
  })
})

describe('S01-02 e S01-V2: o cadastro não revela nada (mesma resposta e ≥ 1,0 s)', () => {
  async function medir(extra: Record<string, unknown>) {
    const inicio = Date.now()
    let pronto = false
    const promessa = conta.criar(amb.deps, { entrada: entradaCriar(extra), ctx: CTX }).then((r) => {
      pronto = true
      return r
    })
    await vi.advanceTimersByTimeAsync(999)
    const antesDe1s = pronto
    await vi.runAllTimersAsync()
    const r = await promessa
    if (!r.ok) throw new Error(r.erro)
    const { email, reenviar_em, expira_em } = r.dados
    return { resto: { email, reenviar_em, expira_em }, antesDe1s, ms: Date.now() - inicio }
  }

  test('e-mail novo, já confirmado, com pendente e CPF já confirmado: mesma saída e nenhuma antes de 1 s', async () => {
    // Base: conta confirmada de outra pessoa com o CPF_LIVRE, e um pendente para "pendente@".
    const token = await tokenDe({ email: 'dona@teste.local' })
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
    await tokenDe({ email: 'pendente@teste.local', cpf: '52998224725' })
    vi.setSystemTime(new Date('2026-10-25T11:00:05-03:00'))

    const casos = [
      { email: 'novo@teste.local', cpf: '52998224725' },
      { email: 'dona@teste.local', cpf: '52998224725' },
      { email: 'pendente@teste.local', cpf: '52998224725' },
      { email: 'outro@teste.local', cpf: CPF_LIVRE },
    ]
    const medidas = []
    for (const caso of casos) {
      vi.setSystemTime(new Date('2026-10-25T11:00:05-03:00'))
      medidas.push(await medir(caso))
    }
    for (const m of medidas) {
      expect(m.antesDe1s).toBe(false)
      expect(m.ms).toBeGreaterThanOrEqual(1000)
    }
    const formas = medidas.map((m) => ({ ...m.resto, email: m.resto.email.replace(/^.\*\*\*/, '?***') }))
    expect(new Set(formas.map((f) => JSON.stringify(f))).size).toBe(1)
  })

  test('com pendente para o e-mail, não chama o Auth de novo', async () => {
    await tokenDe()
    amb.auth.signUp.mockClear()
    expect((await criar()).ok).toBe(true)
    expect(amb.auth.signUp).not.toHaveBeenCalled()
  })
})

describe('S-29: o formulário refeito com o cadastro pendente não reenvia o código nem troca a senha', () => {
  // O item 2 da S-29 saiu na revisão: com o reenvio, o formulário da própria vítima mandaria o código do cadastro
  // plantado antes por outra pessoa com o e-mail dela (e a senha dessa outra pessoa). Fica o comportamento de antes:
  // o "Reenviar código" da tela do código continua sendo o caminho (P-380).
  test('depois de 60 s, com outra senha: sem signUp, sem resend, a senha e os envios do pendente não mudam', async () => {
    await tokenDe()
    vi.setSystemTime(new Date('2026-10-25T10:02:05-03:00'))
    amb.auth.resend.mockClear()
    amb.auth.signUp.mockClear()
    const r = await criar({ senha: 'outraSenha789' })
    expect(r.ok).toBe(true)
    expect(amb.auth.signUp).not.toHaveBeenCalled()
    expect(amb.auth.resend).not.toHaveBeenCalled()
    expect(amb.pendentes[0]?.envios).toBe(1)
    expect(amb.usuarios.get('ana@teste.local')?.senha).toBe(SENHA)
  })
})

describe('S-30 (P-385 l): o formulário conta à parte, em sequência, e não trava a saída', () => {
  const resultado = (r: Awaited<ReturnType<typeof criar>>) => (r.ok ? 'ok' : r.erro)
  const reenviar = (entrada: Record<string, unknown>) =>
    semEsperar(conta.reenviarCodigo(amb.deps, { entrada: { turnstile: TURNSTILE, ...entrada }, ctx: CTX }))
  const recuperar = (email: string) =>
    semEsperar(conta.recuperar(amb.deps, { entrada: { email, turnstile: TURNSTILE }, ctx: CTX }))
  // Cada chamada avança o relógio falso em 1 s (o tempo mínimo): a recusa conferida volta ao horário redondo.
  const ATE_A_HORA_CHEIA = 3595 // às 10:00:05
  const ATE_A_MEIA_NOITE = 46_795 // às 11:00:05 (12:59:55)
  const as = (hora: string) => {
    vi.setSystemTime(new Date(`2026-10-25T${hora}-03:00`))
  }

  test('laço: 4 formulários na hora → o 4º espera a hora cheia; o reenvio e a recuperação continuam livres', async () => {
    const token = await tokenDe()
    for (let i = 0; i < 2; i++) expect(resultado(await criar({ senha: 'outraSenha789' }))).toBe('ok')
    as('10:00:05')
    expect(await criar({ senha: 'outraSenha789' })).toEqual({
      ok: false,
      erro: 'limite_excedido',
      aguarde_s: ATE_A_HORA_CHEIA,
    })
    vi.setSystemTime(new Date('2026-10-25T10:01:05-03:00'))
    expect((await reenviar({ token_cadastro: token })).ok).toBe(true)
    vi.setSystemTime(new Date('2026-10-25T10:02:05-03:00'))
    expect((await recuperar('ana@teste.local')).ok).toBe(true)
  })

  test('sequência: insistir na hora bloqueada não gasta o dia; na hora seguinte, 2 passam e o 3º espera 00:00', async () => {
    for (let i = 0; i < 3; i++) expect(resultado(await criar())).toBe('ok')
    for (let i = 0; i < 11; i++) expect(resultado(await criar())).toBe('limite_excedido')
    vi.setSystemTime(new Date('2026-10-25T11:00:05-03:00'))
    for (let i = 0; i < 2; i++) expect(resultado(await criar())).toBe('ok')
    as('11:00:05')
    expect(await criar()).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: ATE_A_MEIA_NOITE })
  })

  test('senha vazada (P-385 d): 3× senha_vazada, a 4ª limite_excedido, e a recuperação continua livre', async () => {
    for (let i = 0; i < 3; i++) {
      // O dublê devolve o erro uma vez por chamada.
      amb.controle.erroNoSignUp = erroDeSenhaDoAuth(['pwned'])
      expect(await criar()).toEqual({ ok: false, erro: 'entrada_invalida', campos: { senha: 'senha_vazada' } })
    }
    as('10:00:05')
    expect(await criar()).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: ATE_A_HORA_CHEIA })
    vi.setSystemTime(new Date('2026-10-25T10:01:05-03:00'))
    expect((await recuperar('ana@teste.local')).ok).toBe(true)
  })

  test('sem enumeração: os mesmos contadores em qualquer estado da conta, e nunca os do reenvio', async () => {
    const dona = await tokenDe({ email: 'dona@teste.local' })
    expect((await confirmar({ token_cadastro: dona, codigo: CODIGO_CERTO })).ok).toBe(true)
    await tokenDe({ email: 'pendente@teste.local', cpf: '52998224725' })
    const usosDe = async (extra: Record<string, unknown>) => {
      vi.setSystemTime(new Date('2026-10-25T11:00:05-03:00'))
      const antes = amb.chamadasSql.length
      expect((await criar(extra)).ok).toBe(true)
      return amb.chamadasSql
        .slice(antes)
        .filter((c) => c.funcao === 'rate_hit_srv')
        .map((c) => String(c.args.p_chave).split(':')[0])
        .sort()
    }
    const usos = [
      await usosDe({ email: 'novo@teste.local', cpf: '52998224725' }),
      await usosDe({ email: 'dona@teste.local', cpf: '52998224725' }),
      await usosDe({ email: 'pendente@teste.local', cpf: '52998224725' }),
    ]
    for (const u of usos) {
      expect(u).toEqual(['cadastro_email_dia', 'cadastro_email_hora', 'cadastro_ip', 'envio_email_intervalo'])
    }
  })

  test('a recusa do formulário deixa uma linha no registro, sem e-mail, CPF nem id', async () => {
    for (let i = 0; i < 3; i++) await criar()
    amb.deps.falhou.mockClear()
    expect(resultado(await criar())).toBe('limite_excedido')
    expect(amb.deps.falhou).toHaveBeenCalledWith(
      expect.objectContaining({ servico: 'conta.criar', detalhe: 'limite: cadastro_email_hora' }),
    )
    const linhas = JSON.stringify(amb.deps.falhou.mock.calls)
    expect(linhas).not.toContain('ana')
    expect(linhas).not.toContain(CPF_LIVRE)
    expect(linhas).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  })
})

describe('S-29 (P-374): senha vazada no cadastro', () => {
  test('o Auth recusa com o motivo pwned → senha_vazada; nada fica pendente', async () => {
    amb.controle.erroNoSignUp = erroDeSenhaDoAuth(['pwned'])
    expect(await criar()).toEqual({ ok: false, erro: 'entrada_invalida', campos: { senha: 'senha_vazada' } })
    expect(amb.pendentes).toHaveLength(0)
  })

  test('outro motivo do Auth (formato) → senha_fraca, como antes', async () => {
    amb.controle.erroNoSignUp = erroDeSenhaDoAuth(['characters'])
    expect(await criar()).toEqual({ ok: false, erro: 'entrada_invalida', campos: { senha: 'senha_fraca' } })
  })
})

describe('conta confirmar (V1): sem Turnstile; o perfil nasce aqui', () => {
  test('caminho feliz: primeiro nome, sessão para o adaptador, perfil com CPF cifrado e celular com UF do DDD', async () => {
    const token = await tokenDe()
    const r = await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.primeiro_nome).toBe('Ana')
    expect(r.dados.sessao.access_token).toMatch(/^acesso-/)
    const [perfil] = amb.perfis.values()
    expect(perfil?.cpf_enc).not.toContain(CPF_LIVRE)
    expect(perfil?.uf).toBe('SP')
    expect(amb.deps.registrarAcesso).toHaveBeenCalledWith(expect.anything(), CTX, 'conta.confirmar')
  })

  test('S01-V5 (§6 item 10): cpf_enc e telefone_enc sem os dígitos, nem em base64, e presos ao AAD do dono', async () => {
    const token = await tokenDe()
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
    const [[uid, perfil] = []] = amb.perfis.entries()
    const telefoneEnc = perfil?.telefone_enc ?? null
    if (uid === undefined || perfil === undefined || telefoneEnc === null) throw new Error('sem perfil com celular')
    const CELULAR = '11987654821'
    const formatado = CPF_LIVRE.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    for (const [cifra, digitos, coluna] of [
      [perfil.cpf_enc, CPF_LIVRE, 'cpf_enc'],
      [telefoneEnc, CELULAR, 'telefone_enc'],
    ] as const) {
      // Nem no texto guardado nem nos bytes de cada parte (uma "cifra" que fosse só base64 passaria no 1º teste).
      const partes = cifra.split(':').map((p) => Buffer.from(p, 'base64').toString('latin1'))
      for (const texto of [cifra, ...partes]) {
        expect(texto).not.toContain(digitos)
        expect(texto).not.toContain(formatado)
      }
      expect(amb.cripto.decifrar(cifra, `profiles.${coluna}:${uid}`)).toBe(digitos)
      expect(() => amb.cripto.decifrar(cifra, `profiles.${coluna}:outro-usuario`)).toThrow()
      expect(() => amb.cripto.decifrar(cifra, `cadastros_pendentes.dados:${uid}`)).toThrow()
    }
    // Uma coluna não abre com o AAD da outra: a cifra do CPF copiada para o celular não serve.
    expect(() => amb.cripto.decifrar(perfil.cpf_enc, `profiles.telefone_enc:${uid}`)).toThrow()
  })

  test('S01-15: confirmar não pede Turnstile', async () => {
    const token = await tokenDe()
    expect(amb.deps.turnstile).toHaveBeenCalledTimes(1)
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
    expect(amb.deps.turnstile).toHaveBeenCalledTimes(1)
  })

  test('S01-19: sem celular → telefone_enc e uf nulos', async () => {
    const token = await tokenDe({ celular: undefined })
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
    const [perfil] = amb.perfis.values()
    expect(perfil).toMatchObject({ telefone_enc: null, uf: null })
    // S-27: sem celular, sem hash da busca.
    expect(amb.funcoesChamadas()).not.toContain('profile_phone_hash_set')
  })

  test('S-27: com celular, o hash da busca da planilha vai depois do perfil, na sessão nova; sem o número', async () => {
    const token = await tokenDe()
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
    const [perfil] = amb.perfis.values()
    expect(perfil?.telefone_hash).toBe(amb.cripto.hmacCelular('11987654821'))
    const funcoes = amb.funcoesChamadas()
    expect(funcoes.indexOf('profile_phone_hash_set')).toBeGreaterThan(funcoes.indexOf('create_profile'))
    expect(JSON.stringify(amb.chamadasSql)).not.toContain('11987654821')
  })

  test('código com menos de 10 dígitos → codigo_incompleto, sem chamar o Auth', async () => {
    const token = await tokenDe()
    const r = await confirmar({ token_cadastro: token, codigo: '123456789' })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { codigo: 'codigo_incompleto' } })
    expect(amb.auth.verifyOtp).not.toHaveBeenCalled()
  })

  test('código errado → codigo_incorreto', async () => {
    const token = await tokenDe()
    expect(await confirmar({ token_cadastro: token, codigo: CODIGO_ERRADO })).toEqual({
      ok: false,
      erro: 'codigo_incorreto',
    })
  })

  test('S01-07: 5 códigos errados → o 6º, mesmo certo, dá codigo_invalidado; reenviar libera', async () => {
    const token = await tokenDe()
    for (let i = 0; i < 5; i++) {
      expect(await confirmar({ token_cadastro: token, codigo: CODIGO_ERRADO })).toEqual({
        ok: false,
        erro: 'codigo_incorreto',
      })
    }
    amb.auth.verifyOtp.mockClear()
    expect(await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).toEqual({
      ok: false,
      erro: 'codigo_invalidado',
    })
    expect(amb.auth.verifyOtp).not.toHaveBeenCalled()

    vi.setSystemTime(new Date('2026-10-25T10:02:00-03:00'))
    const reenvio = await semEsperar(
      conta.reenviarCodigo(amb.deps, { entrada: { token_cadastro: token, turnstile: TURNSTILE }, ctx: CTX }),
    )
    expect(reenvio.ok).toBe(true)
    expect((await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).ok).toBe(true)
  })

  test('S01-V6: token do cadastro adulterado ou vencido → codigo_incorreto', async () => {
    const token = await tokenDe()
    const adulterado = `${token.slice(0, -4)}AAAA`
    expect(await confirmar({ token_cadastro: adulterado, codigo: CODIGO_CERTO })).toEqual({
      ok: false,
      erro: 'codigo_incorreto',
    })
    vi.setSystemTime(Date.now() + 24 * 3600_000 + 1000)
    expect(await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).toEqual({
      ok: false,
      erro: 'codigo_incorreto',
    })
  })

  test('S01-03: CPF já confirmado por A → B recebe cadastro_nao_concluido, o usuário de B some e A é avisada', async () => {
    const tokenA = await tokenDe({ email: 'a@teste.local' })
    expect((await confirmar({ token_cadastro: tokenA, codigo: CODIGO_CERTO })).ok).toBe(true)
    const tokenB = await tokenDe({ email: 'b@teste.local', nome: 'Bruno Intruso' })
    const idDeB = amb.usuarios.get('b@teste.local')?.id

    expect(await confirmar({ token_cadastro: tokenB, codigo: CODIGO_CERTO })).toEqual({
      ok: false,
      erro: 'cadastro_nao_concluido',
    })
    expect(amb.auth.admin.deleteUser).toHaveBeenCalledWith(idDeB)
    expect(amb.usuarios.has('b@teste.local')).toBe(false)
    const idDeA = amb.usuarios.get('a@teste.local')?.id
    expect(amb.avisos).toEqual([expect.objectContaining({ uid: idDeA, tipo: 'cpf_tentativa' })])
  })

  test('falha do registro de acesso na confirmação → tente_novamente e a sessão é encerrada (o perfil fica)', async () => {
    const token = await tokenDe()
    amb.deps.registrarAcesso.mockResolvedValueOnce(false)
    expect(await confirmar({ token_cadastro: token, codigo: CODIGO_CERTO })).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
    expect(amb.auth.admin.signOut).toHaveBeenCalledWith(expect.stringMatching(/^acesso-/), 'local')
    expect(amb.perfis.size).toBe(1)
  })
})

describe('conta reenviar-codigo (V2): limites por e-mail, sem revelar se há cadastro', () => {
  const reenviar = (entrada: Record<string, unknown>) =>
    semEsperar(conta.reenviarCodigo(amb.deps, { entrada: { turnstile: TURNSTILE, ...entrada }, ctx: CTX }))

  // S-30 (decisão de 03/12): o 1º código, do formulário, conta à parte; os tetos do reenvio não mudam (60 s, 3/h, 5/dia).
  test('S01-06: o 2º em < 60 s → aguarde_reenvio; o 4º reenvio na hora → limite_reenvios; e-mail sem cadastro, idem', async () => {
    const sequencia = async (entrada: Record<string, unknown>) => {
      const respostas = []
      respostas.push(await reenviar(entrada))
      for (let i = 0; i < 4; i++) {
        vi.setSystemTime(Date.now() + 60_000)
        respostas.push(await reenviar(entrada))
      }
      return respostas.map((r) => (r.ok ? 'ok' : r.erro))
    }
    // Véspera: "dona@" vira conta confirmada (nenhum pendente para ela daqui em diante).
    vi.setSystemTime(new Date('2026-10-24T10:00:05-03:00'))
    const tokenDaDona = await tokenDe({ email: 'dona@teste.local', cpf: '52998224725' })
    expect((await confirmar({ token_cadastro: tokenDaDona, codigo: CODIGO_CERTO })).ok).toBe(true)

    // Com cadastro pendente: o `conta criar` conta para os 60 s, mas não para os 3 reenvios por hora (S-30).
    vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
    const token = await tokenDe()
    amb.auth.resend.mockClear()
    expect(await sequencia({ token_cadastro: token })).toEqual(['aguarde_reenvio', 'ok', 'ok', 'ok', 'limite_reenvios'])
    expect(amb.auth.resend).toHaveBeenCalledTimes(3)

    // Sem cadastro pendente (conta já confirmada): mesmas respostas, e nenhum e-mail sai.
    vi.setSystemTime(new Date('2026-10-25T12:00:05-03:00'))
    expect((await criar({ email: 'dona@teste.local', cpf: '52998224725' })).ok).toBe(true)
    amb.auth.resend.mockClear()
    expect(await sequencia({ email: 'dona@teste.local' })).toEqual([
      'aguarde_reenvio',
      'ok',
      'ok',
      'ok',
      'limite_reenvios',
    ])
    expect(amb.auth.resend).not.toHaveBeenCalled()
  })

  test('aguarde_reenvio traz os segundos que faltam', async () => {
    const token = await tokenDe()
    expect(await reenviar({ token_cadastro: token })).toEqual({ ok: false, erro: 'aguarde_reenvio', aguarde_s: 54 })
  })

  test('sem Turnstile → captcha_invalido, sem tocar nos contadores', async () => {
    const r = await semEsperar(conta.reenviarCodigo(amb.deps, { entrada: { email: 'ana@teste.local' }, ctx: CTX }))
    expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.chamadasSql).toEqual([])
  })

  test('token do cadastro vencido → cadastro_expirado (vem do próprio token, não do banco)', async () => {
    const token = selarTokenCadastro(amb.cripto, 'ana@teste.local', Date.now() - 1000)
    expect(await reenviar({ token_cadastro: token })).toEqual({ ok: false, erro: 'cadastro_expirado' })
  })
})

describe('token do cadastro: e-mail selado por 24 h', () => {
  test('abre com a mesma chave e recusa adulteração ou validade vencida', () => {
    const token = selarTokenCadastro(amb.cripto, 'ana@teste.local', Date.now() + 1000)
    expect(token).not.toContain('ana')
    expect(abrirTokenCadastro(amb.cripto, token)).toEqual({ email: 'ana@teste.local', vencido: false })
    expect(abrirTokenCadastro(amb.cripto, `${token}x`)).toBeNull()
    vi.setSystemTime(Date.now() + 2000)
    expect(abrirTokenCadastro(amb.cripto, token)).toEqual({ email: 'ana@teste.local', vencido: true })
  })
})
