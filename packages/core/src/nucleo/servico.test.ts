import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { criarIpConfiavel } from './adaptador.ts'
import { falha, ok } from './erros.ts'
import { FUNCOES_SEM_SESSAO, servico, servicoPublico } from './servico.ts'
import type { Contexto, Dependencias } from './servico.ts'
import { criarVerificadorDeSessao } from './sessao.ts'

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const TOKEN = 'cabecalho.carga.assinatura'
const USUARIO = randomUUID()
const SESSAO = randomUUID()
const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.50'), user_agent: 'teste/1.0', aparelho: null }

/** Dependências dubladas que registram a ordem das etapas. Por padrão, tudo aprova. */
function dubles(aal: 'aal1' | 'aal2' = 'aal1', resposta: RespostaSql = { data: { saldo: 7 }, error: null }) {
  const ordem: string[] = []
  const anotar = (etapa: string) => {
    ordem.push(etapa)
  }
  const getClaims = vi.fn(() => {
    anotar('sessao')
    const claims = { iss: EMISSOR, sub: USUARIO, session_id: SESSAO, role: 'authenticated', aal, amr: [] }
    return Promise.resolve({ data: { claims }, error: null })
  })
  const deps = {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: vi.fn<Dependencias['turnstile']>(() => {
      anotar('turnstile')
      return Promise.resolve(ok(null))
    }),
    conferirPapel: vi.fn<Dependencias['conferirPapel']>(() => {
      anotar('papel')
      return Promise.resolve(ok(null))
    }),
    consumirLimite: vi.fn<Dependencias['consumirLimite']>(() => {
      anotar('limite')
      return Promise.resolve(ok(null))
    }),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>(() => {
      anotar('acesso')
      return Promise.resolve(true)
    }),
    sql: {
      rpc: vi.fn<Dependencias['sql']['rpc']>(() => {
        anotar('sql')
        return Promise.resolve(resposta)
      }),
    },
    auth: () => {
      throw new Error('o Auth não é usado neste teste')
    },
    dbUsuario: () => {
      throw new Error('o dbUsuario não é usado neste teste')
    },
    falhou: vi.fn<NonNullable<Dependencias['falhou']>>(),
  } satisfies Dependencias
  return { deps, ordem, getClaims }
}

/** Serviço de equipe com todas as etapas: Turnstile, papel, limite e registro de acesso. */
const completo = servico({
  nome: 'teste.completo',
  entrada: z.strictObject({ cpf: z.string().regex(/^\d{11}$/, { error: 'cpf_invalido' }) }),
  saida: z.object({ saldo: z.number() }),
  erros: ['chave_ja_usada'],
  turnstile: 'endereco',
  papeis: ['gestao'],
  limite: (dados) => [{ uso: 'teste', valor: dados.cpf, maximo: 5, janela_s: 60 }],
  registrarAcesso: 'teste.completo',
  executar: async (dados, { sql }) => sql.chamar('funcao_de_teste', { p_cpf: dados.cpf }),
})

const ENTRADA = { cpf: '12345678909', turnstile: 'token-do-widget' }

describe('servico(): Zod → Turnstile → sessão → papel → limite → acesso → SQL → erro mapeado', () => {
  test('caminho feliz: as etapas na ordem e a saída filtrada pelo esquema', async () => {
    const { deps, ordem } = dubles('aal2', { data: { saldo: 7, cpf_enc: 'v1:x:y:z' }, error: null })
    const r = await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: { saldo: 7 } })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel', 'limite', 'acesso', 'sql'])
  })

  test('a função SQL recebe p_user_id e p_session_id da sessão verificada, nunca da entrada', async () => {
    const { deps } = dubles('aal2')
    await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })
    expect(deps.sql.rpc).toHaveBeenCalledWith('funcao_de_teste', {
      p_cpf: '12345678909',
      p_user_id: USUARIO,
      p_session_id: SESSAO,
    })
    expect(deps.turnstile).toHaveBeenCalledWith({ token: 'token-do-widget', acao: 'endereco', ip: CTX.ip })
  })

  test('entrada inválida → entrada_invalida com o código do campo; nada mais é chamado', async () => {
    const { deps, ordem } = dubles('aal2')
    const r = await completo(deps, { entrada: { cpf: '123', turnstile: 't' }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { cpf: 'cpf_invalido' } })
    expect(ordem).toEqual([])
  })

  test('campo a mais (ex.: user_id vindo do cliente) → entrada_invalida', async () => {
    const { deps, ordem } = dubles('aal2')
    const r = await completo(deps, { entrada: { ...ENTRADA, user_id: randomUUID() }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida' })
    expect(ordem).toEqual([])
  })

  test('entrada que não é objeto → entrada_invalida', async () => {
    const { deps, ordem } = dubles('aal2')
    for (const entrada of [null, 'texto', ['12345678909'], 42]) {
      expect(await completo(deps, { entrada, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'entrada_invalida' })
    }
    expect(ordem).toEqual([])
  })

  test('Turnstile recusado → captcha_invalido; a sessão nem é verificada', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.turnstile.mockResolvedValueOnce(falha('captcha_invalido'))
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'captcha_invalido',
    })
    expect(ordem).toEqual([])
  })

  test('sem token do Turnstile (o resto válido) → captcha_invalido vindo do verificador (S01-15)', async () => {
    const { deps } = dubles('aal2')
    deps.turnstile.mockResolvedValueOnce(falha('captcha_invalido'))
    const r = await completo(deps, { entrada: { cpf: '12345678909' }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(deps.turnstile).toHaveBeenCalledWith({ token: undefined, acao: 'endereco', ip: CTX.ip })
  })

  test('sem token de acesso → nao_autenticado; o papel não é conferido', async () => {
    const { deps, ordem } = dubles('aal2')
    expect(await completo(deps, { entrada: ENTRADA, token: null, ctx: CTX })).toEqual({
      ok: false,
      erro: 'nao_autenticado',
    })
    expect(ordem).toEqual(['turnstile'])
  })

  test('token recusado pelo getClaims → sessao_encerrada; o papel não é conferido', async () => {
    const { deps, ordem, getClaims } = dubles('aal2')
    getClaims.mockImplementationOnce(() => {
      ordem.push('sessao')
      return Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError' } } as never)
    })
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
    expect(ordem).toEqual(['turnstile', 'sessao'])
  })

  test('serviço da equipe com sessão aal1 → mfa_obrigatorio, sem consultar o papel no banco', async () => {
    const { deps, ordem } = dubles('aal1')
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
    expect(ordem).toEqual(['turnstile', 'sessao'])
  })

  test('papel recusado → sem_permissao; o limite não é consumido', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.conferirPapel.mockImplementationOnce(() => {
      ordem.push('papel')
      return Promise.resolve(falha('sem_permissao'))
    })
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel'])
    expect(deps.conferirPapel).toHaveBeenCalledWith(expect.objectContaining({ user_id: USUARIO }), ['gestao'])
  })

  test('limite estourado → limite_excedido com aguarde_s; o acesso não é registrado', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.consumirLimite.mockImplementationOnce(() => {
      ordem.push('limite')
      return Promise.resolve(falha('limite_excedido', { aguarde_s: 120 }))
    })
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_excedido',
      aguarde_s: 120,
    })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel', 'limite'])
    expect(deps.consumirLimite).toHaveBeenCalledWith([{ uso: 'teste', valor: '12345678909', maximo: 5, janela_s: 60 }])
  })

  test('P-154: limite que falha sem estourar (banco) → o código do contador, registrado na etapa limite', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.consumirLimite.mockResolvedValueOnce(falha('tente_novamente'))
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel'])
    expect(deps.falhou).toHaveBeenCalledWith({ servico: 'teste.completo', etapa: 'limite', detalhe: 'tente_novamente' })
    // Estourar o limite é recusa normal: não é registrado como falha.
    deps.consumirLimite.mockResolvedValueOnce(falha('limite_excedido', { aguarde_s: 60 }))
    await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })
    expect(deps.falhou).toHaveBeenCalledTimes(1)
  })

  test('falha do registro de acesso (Marco Civil) → tente_novamente; a função SQL não roda', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.registrarAcesso.mockImplementationOnce(() => {
      ordem.push('acesso')
      return Promise.resolve(false)
    })
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'tente_novamente',
    })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel', 'limite', 'acesso'])
  })

  test('P-148: o registro de acesso diz que a sessão acabou → sessao_encerrada (a tela manda ao login)', async () => {
    const { deps, ordem } = dubles('aal2')
    deps.registrarAcesso.mockImplementationOnce(() => {
      ordem.push('acesso')
      return Promise.resolve('sessao_encerrada')
    })
    expect(await completo(deps, { entrada: ENTRADA, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
    expect(ordem).toEqual(['turnstile', 'sessao', 'papel', 'limite', 'acesso'])
  })

  test('P-148: na ajuda (entrar, confirmar), sessão encerrada no registro continua sendo recusa (falso)', async () => {
    const { deps } = dubles('aal1')
    deps.registrarAcesso.mockResolvedValueOnce('sessao_encerrada')
    const entrar = servico({
      nome: 'teste.registro_na_ajuda',
      entrada: z.strictObject({}),
      executar: async (_dados, ajuda) => ok(await ajuda.registrarAcesso('conta.entrar')),
    })
    expect(await entrar(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: true, dados: false })
  })
})

describe('servico(): erros mapeados e nada vaza', () => {
  type Proprio = 'chave_ja_usada' | 'conta_sinalizada' | 'conta_restrita'
  const simples = (erros: readonly Proprio[] = [], papeis?: ['logistica']) =>
    servico({
      nome: 'teste.simples',
      entrada: z.strictObject({}),
      erros,
      ...(papeis === undefined ? {} : { papeis }),
      executar: async (_dados, { sql }) =>
        sql.chamar('funcao', {}, { sobrescrita: { account_flagged: 'conta_sinalizada' } }),
    })
  const chamar = (s: ReturnType<typeof simples>, deps: Dependencias) => s(deps, { entrada: {}, token: TOKEN, ctx: CTX })

  test('exceção da função SQL vira o código do contrato', async () => {
    const { deps } = dubles('aal1', { data: null, error: { code: '42501', message: 'forbidden' } })
    expect(await chamar(simples(), deps)).toEqual({ ok: false, erro: 'sem_permissao' })
  })

  test('recusa devolvida ({ok:false, motivo}) declarada pelo serviço passa', async () => {
    const { deps } = dubles('aal1', { data: { ok: false, motivo: 'key_already_used' }, error: null })
    expect(await chamar(simples(['chave_ja_usada']), deps)).toEqual({ ok: false, erro: 'chave_ja_usada' })
  })

  test('código que o serviço não declarou vira erro_interno e é registrado sem texto do banco', async () => {
    const { deps } = dubles('aal1', { data: { ok: false, motivo: 'key_already_used' }, error: null })
    expect(await chamar(simples(), deps)).toEqual({ ok: false, erro: 'erro_interno' })
    expect(deps.falhou).toHaveBeenCalledWith({ servico: 'teste.simples', etapa: 'saida', detalhe: 'chave_ja_usada' })
  })

  test('erro do Postgres com dados da linha → erro_interno; o registro leva só o SQLSTATE', async () => {
    const message = 'new row violates check constraint: Failing row contains (pessoa@teste.local, 12345678909)'
    const { deps } = dubles('aal1', { data: null, error: { code: '23514', message } })
    const r = await chamar(simples(), deps)
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain('12345678909')
    expect(deps.falhou).toHaveBeenCalledWith({ servico: 'teste.simples', etapa: 'execucao', detalhe: 'sqlstate 23514' })
  })

  test('P-154: falha passageira do banco (deadlock) → tente_novamente, ainda registrada com o SQLSTATE', async () => {
    const { deps } = dubles('aal1', { data: null, error: { code: '40P01', message: 'deadlock detected' } })
    expect(await chamar(simples(), deps)).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(deps.falhou).toHaveBeenCalledWith({ servico: 'teste.simples', etapa: 'execucao', detalhe: 'sqlstate 40P01' })
  })

  test('P-154: API sem resposta (rede) → servico_pausado, registrada sem texto do erro', async () => {
    const erro = { code: '', message: 'TypeError: fetch failed', status: 0 }
    const { deps } = dubles('aal1', { data: null, error: erro })
    expect(await chamar(simples(), deps)).toEqual({ ok: false, erro: 'servico_pausado' })
    expect(deps.falhou).toHaveBeenCalledWith({
      servico: 'teste.simples',
      etapa: 'execucao',
      detalhe: 'sqlstate ? http 0',
    })
  })

  describe('S-23: função que o banco ainda não tem (o site sobe antes do `aplicar`)', () => {
    const tela = servico({
      nome: 'teste.ausente',
      entrada: z.strictObject({}),
      erros: ['cupom_nao_encontrado'],
      executar: async (_dados, { sql }) => sql.chamar('funcao_nova', {}, { seAusente: 'cupom_nao_encontrado' }),
    })
    const semOpcao = servico({
      nome: 'teste.ausente',
      entrada: z.strictObject({}),
      erros: ['cupom_nao_encontrado'],
      executar: async (_dados, { sql }) => sql.chamar('funcao_nova'),
    })
    const ver = (s: typeof tela, deps: Dependencias) => s(deps, { entrada: {}, token: TOKEN, ctx: CTX })

    test.each([
      ['PostgREST sem a função no cache', 'PGRST202', 'Could not find the function public.funcao_nova'],
      ['Postgres sem a função', '42883', 'function public.funcao_nova(uuid) does not exist'],
    ])('%s → o código pedido em seAusente, registrado só com o SQLSTATE', async (_n, code, message) => {
      const { deps } = dubles('aal1', { data: null, error: { code, message, status: 404 } })
      expect(await ver(tela, deps)).toEqual({ ok: false, erro: 'cupom_nao_encontrado' })
      expect(deps.falhou).toHaveBeenCalledWith({
        servico: 'teste.ausente',
        etapa: 'execucao',
        detalhe: `sqlstate ${code}`,
      })
    })

    test('sem seAusente, a função que falta continua erro_interno', async () => {
      const erro = { code: 'PGRST202', message: 'Could not find the function', status: 404 }
      const { deps } = dubles('aal1', { data: null, error: erro })
      expect(await ver(semOpcao, deps)).toEqual({ ok: false, erro: 'erro_interno' })
    })

    test('com seAusente, os outros erros seguem o mapa (inexistente, passageiro, defeito)', async () => {
      const casos = [
        [{ code: 'P0002', message: 'receipt_not_found' }, 'cupom_nao_encontrado'],
        [{ code: '40P01', message: 'deadlock detected' }, 'tente_novamente'],
        [{ code: '42501', message: 'forbidden' }, 'sem_permissao'],
        [{ code: '42703', message: 'column x does not exist' }, 'erro_interno'],
      ] as const
      for (const [error, esperado] of casos) {
        const { deps } = dubles('aal1', { data: null, error })
        expect(await ver(tela, deps)).toEqual({ ok: false, erro: esperado })
      }
    })
  })

  test('participante nunca recebe conta_sinalizada: vira conta_restrita, mesmo se o serviço declarar (§4.5)', async () => {
    const { deps } = dubles('aal1', { data: null, error: { code: '42501', message: 'account_flagged' } })
    expect(await chamar(simples(['conta_sinalizada', 'conta_restrita']), deps)).toEqual({
      ok: false,
      erro: 'conta_restrita',
    })
    expect(await chamar(simples(['conta_sinalizada']), deps)).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('a equipe (logística) recebe conta_sinalizada quando o serviço declara', async () => {
    const { deps } = dubles('aal2', { data: null, error: { code: '42501', message: 'account_flagged' } })
    expect(await chamar(simples(['conta_sinalizada'], ['logistica']), deps)).toEqual({
      ok: false,
      erro: 'conta_sinalizada',
    })
  })

  test('o serviço não consegue passar p_user_id, p_actor nem p_session_id por conta própria', async () => {
    for (const parametro of ['p_user_id', 'p_actor', 'p_session_id']) {
      const { deps } = dubles('aal1')
      const forjado = servico({
        nome: 'teste.forjado',
        entrada: z.strictObject({}),
        executar: async (_dados, { sql }) => sql.chamar('funcao', { [parametro]: randomUUID() }),
      })
      expect(await forjado(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
      expect(deps.sql.rpc).not.toHaveBeenCalled()
    }
  })

  test('com ator p_actor, p_user_id é o alvo (staff_invite); p_actor e p_session_id continuam só da sessão', async () => {
    const alvo = randomUUID()
    const { deps } = dubles('aal2')
    const convite = servico({
      nome: 'teste.alvo',
      entrada: z.strictObject({}),
      papeis: ['gestao'],
      executar: async (_dados, { sql }) => sql.chamar('staff_invite', { p_user_id: alvo }, { ator: 'p_actor' }),
    })
    await convite(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(deps.sql.rpc).toHaveBeenCalledWith('staff_invite', {
      p_user_id: alvo,
      p_actor: USUARIO,
      p_session_id: SESSAO,
    })

    for (const parametro of ['p_actor', 'p_session_id']) {
      const { deps: outras } = dubles('aal2')
      const forjado = servico({
        nome: 'teste.forjado_ator',
        entrada: z.strictObject({}),
        papeis: ['gestao'],
        executar: async (_dados, { sql }) => sql.chamar('funcao', { [parametro]: randomUUID() }, { ator: 'p_actor' }),
      })
      expect(await forjado(outras, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: 'erro_interno',
      })
      expect(outras.sql.rpc).not.toHaveBeenCalled()
    }
  })

  test('funções da equipe que usam p_actor recebem o ator da sessão', async () => {
    const { deps } = dubles('aal2')
    const lista = servico({
      nome: 'teste.ator',
      entrada: z.strictObject({}),
      papeis: ['gestao'],
      executar: async (_dados, { sql }) => sql.chamar('admin_lgpd_list', { p_limite: 20 }, { ator: 'p_actor' }),
    })
    await lista(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(deps.sql.rpc).toHaveBeenCalledWith('admin_lgpd_list', {
      p_limite: 20,
      p_actor: USUARIO,
      p_session_id: SESSAO,
    })
  })

  test('exceção no serviço → erro_interno, registrada só com o nome do erro', async () => {
    const { deps } = dubles('aal1')
    const quebra = servico({
      nome: 'teste.quebra',
      entrada: z.strictObject({}),
      executar: () => Promise.reject(new RangeError('cpf 12345678909 no texto')),
    })
    expect(await quebra(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
    expect(deps.falhou).toHaveBeenCalledWith({ servico: 'teste.quebra', etapa: 'execucao', detalhe: 'RangeError' })
  })

  test('saída fora do esquema → erro_interno (nada de linha inteira do banco)', async () => {
    const { deps } = dubles('aal1', { data: { outra: 'coisa' }, error: null })
    const s = servico({
      nome: 'teste.saida',
      entrada: z.strictObject({}),
      saida: z.object({ saldo: z.number() }),
      executar: async (_dados, { sql }) => {
        const r = await sql.chamar('funcao')
        return r.ok ? ok(r.dados as { saldo: number }) : r
      },
    })
    expect(await s(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

describe('servicoPublico(): sem sessão, exceções declaradas', () => {
  const publico = servicoPublico({
    nome: 'teste.publico',
    entrada: z.strictObject({ email: z.email({ error: 'email_invalido' }) }),
    turnstile: 'cadastro',
    semSessao: ['signup_pending_status'],
    limite: (dados) => [{ uso: 'cadastro_email', valor: dados.email, maximo: 3, janela_s: 3600 }],
    executar: async (dados, { sql }) => sql.chamar('signup_pending_status', { p_email: dados.email }),
  })

  test('Zod → Turnstile → limite → função declarada, sem verificar sessão', async () => {
    const { deps, ordem } = dubles()
    const r = await publico(deps, { entrada: { email: 'a@teste.local', turnstile: 't' }, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: { saldo: 7 } })
    expect(ordem).toEqual(['turnstile', 'limite', 'sql'])
    expect(deps.sql.rpc).toHaveBeenCalledWith('signup_pending_status', { p_email: 'a@teste.local' })
  })

  test('função sem sessão não declarada → erro_interno, sem chamar o banco', async () => {
    const { deps } = dubles()
    const intruso = servicoPublico({
      nome: 'teste.intruso',
      entrada: z.strictObject({}),
      semSessao: ['signup_pending_status'],
      executar: async (_dados, { sql }) => sql.chamar('signup_pending_save' as 'signup_pending_status'),
    })
    expect(await intruso(deps, { entrada: {}, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
    expect(deps.sql.rpc).not.toHaveBeenCalled()
  })
})

describe('servico(): sessão conferida no banco e ajudas da conta (S-01)', () => {
  test('sessão que o banco não reconhece (not_authenticated) → sessao_encerrada (S01-10)', async () => {
    const { deps } = dubles('aal1', { data: null, error: { code: '28000', message: 'not_authenticated' } })
    const resumo = servico({
      nome: 'teste.resumo',
      entrada: z.strictObject({}),
      executar: async (_dados, { sql }) => sql.chamar('account_summary'),
    })
    expect(await resumo(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'sessao_encerrada' })
  })

  test('o serviço vê o motivo cru da recusa devolvida, mas ele nunca sai na resposta', async () => {
    const { deps } = dubles('aal1', { data: { ok: false, motivo: 'pendente_existente' }, error: null })
    let visto: string | undefined
    const s = servico({
      nome: 'teste.motivo',
      entrada: z.strictObject({}),
      erros: ['cadastro_nao_concluido'],
      executar: async (_dados, { sql }) => {
        const r = await sql.chamar('funcao')
        if (!r.ok) visto = r.motivo
        return r
      },
    })
    const r = await s(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(visto).toBe('pendente_existente')
    expect(r).toEqual({ ok: false, erro: 'cadastro_nao_concluido' })
  })

  test('encerrar() chama o signOut do Auth com o token desta chamada e o escopo pedido', async () => {
    const { deps } = dubles('aal1')
    const signOut = vi.fn(() => Promise.resolve({ data: null, error: null }))
    const comAuth = { ...deps, auth: () => ({ admin: { signOut } }) as never }
    const sair = servico({
      nome: 'teste.sair',
      entrada: z.strictObject({}),
      executar: async (_dados, ajuda) => ok(await ajuda.encerrar('global')),
    })
    expect(await sair(comAuth, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: true, dados: true })
    expect(signOut).toHaveBeenCalledWith(TOKEN, 'global')
  })

  test('sem cripto ou sinais nas dependências, o serviço que precisa deles falha fechado', async () => {
    const { deps } = dubles('aal1')
    const cifra = servico({
      nome: 'teste.cifra',
      entrada: z.strictObject({}),
      executar: (_dados, ajuda) => Promise.resolve(ok(ajuda.cripto().hmacCpf('12345678909'))),
    })
    expect(await cifra(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('S-10: email() é o transporte das dependências; ausente ou null → null, sem erro (o serviço não envia)', async () => {
    const { deps } = dubles('aal1')
    const temEmail = servico({
      nome: 'teste.email',
      entrada: z.strictObject({}),
      executar: (_dados, ajuda) => Promise.resolve(ok(ajuda.email() === null ? 'sem' : 'com')),
    })
    const chamada = { entrada: {}, token: TOKEN, ctx: CTX }
    expect(await temEmail(deps, chamada)).toEqual({ ok: true, dados: 'sem' })
    expect(await temEmail({ ...deps, email: () => null }, chamada)).toEqual({ ok: true, dados: 'sem' })
    const transporte = { enviar: vi.fn(() => Promise.resolve({ ok: true as const })) }
    expect(await temEmail({ ...deps, email: () => transporte }, chamada)).toEqual({ ok: true, dados: 'com' })
    expect(transporte.enviar).not.toHaveBeenCalled()
  })
})

describe('servico(): funções sem sessão declaradas (reautenticação do resgate, S-07)', () => {
  const reautenticar = servico({
    nome: 'teste.reautenticar',
    entrada: z.strictObject({ funcao: z.string() }),
    semSessao: ['login_check_srv'],
    executar: async (dados, ajuda) =>
      ajuda.semSessao.chamar(dados.funcao as 'login_check_srv', { p_chave: 'login:abc' }),
  })

  test('a função declarada roda sem p_user_id nem p_session_id (exceção declarada da D34)', async () => {
    const { deps } = dubles('aal1')
    const r = await reautenticar(deps, { entrada: { funcao: 'login_check_srv' }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: { saldo: 7 } })
    expect(deps.sql.rpc).toHaveBeenCalledWith('login_check_srv', { p_chave: 'login:abc' })
  })

  test('função sem sessão não declarada → erro_interno, sem chamar o banco', async () => {
    const { deps } = dubles('aal1')
    const r = await reautenticar(deps, { entrada: { funcao: 'login_fail_srv' }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(deps.sql.rpc).not.toHaveBeenCalled()
  })

  test('a sessão continua verificada antes: sem token, nada roda', async () => {
    const { deps } = dubles('aal1')
    const r = await reautenticar(deps, { entrada: { funcao: 'login_check_srv' }, token: null, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'nao_autenticado' })
    expect(deps.sql.rpc).not.toHaveBeenCalled()
  })
})

describe('servicoPublico(): comSessao para quem cria a sessão (confirmar, entrar, redefinir)', () => {
  const entrar = servicoPublico({
    nome: 'teste.entrar',
    entrada: z.strictObject({ token: z.string() }),
    executar: async (dados, ajuda) => {
      const comSessao = await ajuda.comSessao(dados.token)
      if (!comSessao.ok) return comSessao
      return comSessao.dados.sql.chamar('account_summary')
    },
  })

  test('o token novo é verificado como qualquer outro e a função recebe p_user_id e p_session_id dele', async () => {
    const { deps, ordem } = dubles()
    expect(await entrar(deps, { entrada: { token: TOKEN }, ctx: CTX })).toEqual({ ok: true, dados: { saldo: 7 } })
    expect(ordem).toEqual(['sessao', 'sql'])
    expect(deps.sql.rpc).toHaveBeenCalledWith('account_summary', { p_user_id: USUARIO, p_session_id: SESSAO })
  })

  test('token recusado → sessao_encerrada, sem chamar o banco', async () => {
    const { deps, getClaims } = dubles()
    getClaims.mockImplementationOnce(() =>
      Promise.resolve({ data: null, error: { name: 'AuthInvalidJwtError' } } as never),
    )
    expect(await entrar(deps, { entrada: { token: TOKEN }, ctx: CTX })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(deps.sql.rpc).not.toHaveBeenCalled()
  })
})

describe('FUNCOES_SEM_SESSAO: as mesmas exceções declaradas da matriz do 000_invariantes (P-026)', () => {
  test('lista igual à de sem_sessao_declaradas', () => {
    expect([...FUNCOES_SEM_SESSAO].sort()).toEqual(
      [
        'cpf_impedido_srv',
        'limpar_contadores_srv',
        'login_alerta_srv',
        'login_check_srv',
        'login_fail_srv',
        'rate_hit_srv',
        'signup_pending_expired',
        'signup_pending_save',
        'signup_pending_status',
        'storage_cleanup_candidates',
        'storage_cleanup_done',
      ].sort(),
    )
  })
})
