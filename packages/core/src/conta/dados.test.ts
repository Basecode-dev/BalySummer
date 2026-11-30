import { describe, expect, test, vi } from 'vitest'
import { aadDoCelular } from '../cripto/celular.ts'
import { criarRegistroDeAcesso } from '../nucleo/contadores.ts'
import { contexto, EMAIL, montarResgate, SENHA, TURNSTILE } from '../resgate/dubles.fixture.ts'
import { DADOS_POR_HORA } from './dados.ts'
import { nascidoAte } from './esquemas.ts'
import { conta } from './index.ts'

/**
 * `conta dados` (S-11, P-304): o participante corrige o nome, a data de nascimento e o celular, com o Turnstile
 * `perfil`, a senha de novo e o limite por hora. A regra de verdade (idade no banco, cópia do celular para os brindes
 * em conferência, sino e auditoria sem valores) é provada no pgTAP `perfil_editavel` da frente B; aqui, o serviço.
 */

const GRAVADO = {
  ok: true,
  alterados: ['nome', 'nascimento', 'celular'],
  brindes_liberados: 0,
  brindes_atualizados: 1,
  brindes_com_a_logistica: 2,
}

const NOME = 'Ana Souza Lima'
const NASCIMENTO = '1990-05-20'

function entrada(extra: Record<string, unknown> = {}) {
  return {
    nome: NOME,
    nascimento: NASCIMENTO,
    celular: '(21) 98765-4321',
    senha: SENHA,
    turnstile: TURNSTILE,
    ...extra,
  }
}

function semCampo(campo: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entrada()).filter(([nome]) => nome !== campo))
}

function alterar(amb: ReturnType<typeof montarResgate>, dados: Record<string, unknown>, token?: string | null) {
  return conta.alterarDados(amb.deps, {
    entrada: dados,
    token: token === undefined ? amb.participante.token : token,
    ctx: contexto(),
  })
}

function gravando(amb: ReturnType<typeof montarResgate>, resposta: Record<string, unknown> = GRAVADO) {
  amb.responder('set_profile_data', () => ({ data: resposta, error: null }))
  return amb
}

describe('conta dados (S-11): nome, nascimento e celular, com Turnstile perfil e a senha de novo', () => {
  test('caminho feliz: só quais campos mudaram e as contagens dos brindes; nenhum valor volta', async () => {
    const amb = gravando(montarResgate())
    const r = await alterar(amb, entrada({ nome: '  Ana   Souza Lima ' }))
    expect(r).toEqual({
      ok: true,
      dados: {
        alterados: ['nome', 'nascimento', 'celular'],
        brindes_liberados: 0,
        brindes_atualizados: 1,
        brindes_com_a_logistica: 2,
      },
    })
    for (const pedaco of ['Ana', '1990', '21987654321', '98765']) expect(JSON.stringify(r)).not.toContain(pedaco)
    expect(amb.acessos).toEqual(['conta.alterarDados'])
  })

  test('a função recebe só o que o servidor montou: chaves exatas, sessão da verificação, nome normalizado', async () => {
    const amb = gravando(montarResgate())
    await alterar(amb, entrada({ nome: '  Ana   Souza Lima ' }))
    const [chamada] = amb.chamadasDe('set_profile_data')
    const args = chamada?.args ?? {}
    expect(Object.keys(args).sort()).toEqual(
      ['p_nascimento', 'p_nome', 'p_session_id', 'p_telefone_enc', 'p_uf', 'p_user_id'].sort(),
    )
    expect(args.p_user_id).toBe(amb.participante.uid)
    expect(args.p_session_id).toBe(amb.participante.sid)
    expect(args.p_nome).toBe(NOME)
    expect(args.p_nascimento).toBe(NASCIMENTO)
  })

  test('celular cifrado com a AAD do perfil (a mesma do cadastro e do resgate) e a UF do DDD; nunca em claro', async () => {
    const amb = gravando(montarResgate())
    await alterar(amb, entrada())
    const args = amb.chamadasDe('set_profile_data')[0]?.args ?? {}
    expect(amb.cripto.decifrar(String(args.p_telefone_enc), aadDoCelular(amb.participante.uid))).toBe('21987654321')
    expect(() => amb.cripto.decifrar(String(args.p_telefone_enc), aadDoCelular(amb.gestao.uid))).toThrow()
    expect(args.p_uf).toBe('RJ')
    expect(JSON.stringify(amb.chamadas)).not.toContain('21987654321')
    expect(JSON.stringify(amb.registros)).not.toContain('21987654321')
  })

  test('sem celular: p_telefone_enc e p_uf nulos (o atual fica; o celular só é trocado, nunca apagado)', async () => {
    const amb = gravando(montarResgate(), { ...GRAVADO, alterados: ['nascimento'], brindes_atualizados: 0 })
    const r = await alterar(amb, semCampo('celular'))
    expect(r).toEqual({
      ok: true,
      dados: { alterados: ['nascimento'], brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 2 },
    })
    const args = amb.chamadasDe('set_profile_data')[0]?.args ?? {}
    expect(args.p_telefone_enc).toBeNull()
    expect(args.p_uf).toBeNull()
  })

  test('nada mudou: alterados vazio, sem erro', async () => {
    const amb = gravando(montarResgate(), {
      ok: true,
      alterados: [],
      brindes_liberados: 0,
      brindes_atualizados: 0,
      brindes_com_a_logistica: 0,
    })
    expect(await alterar(amb, entrada())).toEqual({
      ok: true,
      dados: { alterados: [], brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 },
    })
  })

  test('S-12 (regulamento vs3): o celular completa o perfil e o banco libera os brindes que esperavam', async () => {
    const amb = gravando(montarResgate(), { ...GRAVADO, alterados: ['celular'], brindes_liberados: 2 })
    expect(await alterar(amb, entrada())).toEqual({
      ok: true,
      dados: { alterados: ['celular'], brindes_liberados: 2, brindes_atualizados: 1, brindes_com_a_logistica: 2 },
    })
  })

  test('S-12, janela do deploy: a função antiga responde sem brindes_liberados → 0 (nada foi liberado)', async () => {
    const antiga = Object.fromEntries(Object.entries(GRAVADO).filter(([chave]) => chave !== 'brindes_liberados'))
    const amb = gravando(montarResgate(), antiga)
    expect(await alterar(amb, entrada())).toMatchObject({ ok: true, dados: { brindes_liberados: 0 } })
  })

  test('ordem do pipeline: Turnstile → limite → registro de acesso → senha (e-mail da conta) → função SQL', async () => {
    const amb = gravando(montarResgate())
    const { mock: rpc } = vi.spyOn(amb.deps.sql, 'rpc')
    await alterar(amb, entrada())
    const ordemDa = (funcao: string) => rpc.invocationCallOrder[rpc.calls.findIndex(([f]) => f === funcao)] ?? -1
    const ordem = [
      vi.mocked(amb.deps.turnstile).mock.invocationCallOrder[0] ?? -1,
      ordemDa('rate_hit_srv'),
      vi.mocked(amb.deps.registrarAcesso).mock.invocationCallOrder[0] ?? -1,
      amb.auth.admin.getUserById.mock.invocationCallOrder[0] ?? -1,
      ordemDa('login_check_srv'),
      amb.auth.signInWithPassword.mock.invocationCallOrder[0] ?? -1,
      ordemDa('set_profile_data'),
    ]
    expect(ordem.every((n) => n > 0)).toBe(true)
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem)
  })

  test('o Turnstile pedido é o da ação perfil; sem ele → captcha_invalido e nada mais roda (nem a senha)', async () => {
    const amb = gravando(montarResgate())
    await alterar(amb, entrada())
    expect(amb.deps.turnstile).toHaveBeenCalledWith(expect.objectContaining({ acao: 'perfil' }))
    const outro = montarResgate()
    expect(await alterar(outro, semCampo('turnstile'))).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(outro.signIns).toHaveLength(0)
    expect(outro.chamadas).toHaveLength(0)
  })

  test('do cliente nunca vêm user_id, cifra, UF, CPF nem e-mail: campo a mais → entrada_invalida, nada roda', async () => {
    const amb = gravando(montarResgate())
    for (const extra of [
      { user_id: amb.gestao.uid },
      { p_user_id: amb.gestao.uid },
      { telefone_enc: 'v1:a:b:c' },
      { uf: 'SP' },
      { cpf: '52998224725' },
      { email: 'outra@teste.local' },
    ]) {
      expect(await alterar(amb, entrada(extra))).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(amb.chamadas).toHaveLength(0)
    expect(amb.signIns).toHaveLength(0)
  })

  test('as regras do cadastro: nome e sobrenome, data real, 18 anos e celular com DDD; nada roda', async () => {
    const amb = gravando(montarResgate())
    const casos: [Record<string, unknown>, Record<string, string>][] = [
      [{ nome: 'Ana' }, { nome: 'nome_invalido' }],
      [{ nome: 'A'.repeat(60) + ' ' + 'B'.repeat(60) }, { nome: 'nome_invalido' }],
      [{ nascimento: '1990-02-30' }, { nascimento: 'nascimento_invalido' }],
      [{ nascimento: '20/05/1990' }, { nascimento: 'nascimento_invalido' }],
      [{ nascimento: nascidoAte(17) }, { nascimento: 'menor_de_idade' }],
      [{ celular: '1198765432' }, { celular: 'celular_invalido' }],
      [{ celular: '20987654321' }, { celular: 'celular_invalido' }],
      [{ celular: '' }, { celular: 'celular_invalido' }],
    ]
    for (const [extra, campos] of casos) {
      expect(await alterar(amb, entrada(extra))).toEqual({ ok: false, erro: 'entrada_invalida', campos })
    }
    expect(await alterar(amb, semCampo('nome'))).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(await alterar(amb, semCampo('nascimento'))).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(amb.chamadas).toHaveLength(0)
  })

  test('menor de 18 pelo banco (inelegivel, a idade mínima do parâmetro) → menor_de_idade no campo do nascimento', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_data', () => ({ data: { ok: false, motivo: 'inelegivel' }, error: null }))
    expect(await alterar(amb, entrada())).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { nascimento: 'menor_de_idade' },
    })
  })

  test('a reautenticação usa o e-mail da conta da sessão e encerra a sessão nova na hora', async () => {
    const amb = gravando(montarResgate())
    await alterar(amb, entrada())
    expect(amb.signIns).toEqual([{ email: EMAIL, password: SENHA }])
    expect(amb.auth.admin.getUserById).toHaveBeenCalledWith(amb.participante.uid)
    expect(amb.signOuts).toHaveLength(1)
    expect(amb.signOuts[0]?.token).toMatch(/^nova-/)
    expect(amb.signOuts[0]?.escopo).toBe('local')
    expect(amb.signOuts.some((s) => s.token === amb.participante.token)).toBe(false)
  })

  test('senha errada → senha_incorreta; nada é gravado; a senha não vaza', async () => {
    const amb = gravando(montarResgate())
    const senhaErrada = 'senhaRoubada999'
    const r = await alterar(amb, entrada({ senha: senhaErrada }))
    expect(r).toEqual({ ok: false, erro: 'senha_incorreta' })
    expect(amb.chamadasDe('set_profile_data')).toHaveLength(0)
    expect(JSON.stringify(r)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.registros)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.chamadas)).not.toContain(senhaErrada)
  })

  test('5 senhas erradas → acesso_bloqueado (o bloqueio da reautenticação, o mesmo do endereço); a 6ª nem chama o Auth', async () => {
    const amb = gravando(montarResgate())
    const respostas = []
    for (let i = 0; i < 5; i++) respostas.push(await alterar(amb, entrada({ senha: `errada${String(i)}x` })))
    expect(respostas.slice(0, 4).every((r) => !r.ok && r.erro === 'senha_incorreta')).toBe(true)
    expect(respostas[4]).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    const chamadasAntes = amb.signIns.length
    const sexta = await alterar(amb, entrada())
    expect(sexta).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    expect(sexta.ok ? 0 : (sexta.aguarde_s ?? 0)).toBeGreaterThan(0)
    expect(amb.signIns).toHaveLength(chamadasAntes)
    const chaves = new Set(amb.chamadasDe('login_check_srv').map((c) => String(c.args.p_chave)))
    expect(chaves).toEqual(new Set([amb.sinais.chave('reautenticacao', amb.participante.uid)]))
    expect(amb.chamadasDe('set_profile_data')).toHaveLength(0)
  })

  test(`limite de ${String(DADOS_POR_HORA)} por hora, contado antes da senha, com o HMAC do usuário`, async () => {
    const amb = gravando(montarResgate())
    const respostas = []
    for (let i = 0; i <= DADOS_POR_HORA; i++) respostas.push(await alterar(amb, entrada()))
    expect(respostas.slice(0, DADOS_POR_HORA).every((r) => r.ok)).toBe(true)
    expect(respostas[DADOS_POR_HORA]).toMatchObject({ ok: false, erro: 'limite_excedido' })
    // A 11ª nem chega à senha (não gasta tentativa do bloqueio) nem à função.
    expect(amb.signIns).toHaveLength(DADOS_POR_HORA)
    expect(amb.chamadasDe('set_profile_data')).toHaveLength(DADOS_POR_HORA)
    const chaves = new Set(amb.chamadasDe('rate_hit_srv').map((c) => String(c.args.p_chave)))
    expect(chaves).toEqual(new Set([amb.sinais.chave('dados', amb.participante.uid)]))
  })

  test('conta bloqueada → conta_restrita; sessão encerrada → sessao_encerrada; sem token → nao_autenticado', async () => {
    const amb = montarResgate()
    amb.lancar('set_profile_data', 'account_blocked', '42501')
    expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: 'conta_restrita' })
    amb.lancar('set_profile_data', 'not_authenticated', '28000')
    expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(await alterar(amb, entrada(), null)).toEqual({ ok: false, erro: 'nao_autenticado' })
  })

  test.each([
    ['invalid_input', '22023', 'entrada_invalida'],
    ['profile_not_found', '42501', 'sem_permissao'],
    ['canceling statement due to lock timeout', '55P03', 'tente_novamente'],
  ])('mapa SQL: %s → %s', async (sql, sqlstate, contrato) => {
    const amb = montarResgate()
    amb.lancar('set_profile_data', sql, sqlstate)
    expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: contrato })
  })

  test('resposta do banco fora do contrato (campo que não se edita, contagem negativa) → erro_interno', async () => {
    for (const resposta of [
      { ...GRAVADO, alterados: ['cpf'] },
      { ...GRAVADO, alterados: ['email'] },
      { ...GRAVADO, brindes_atualizados: -1 },
      { ...GRAVADO, brindes_liberados: -1 },
      { ...GRAVADO, brindes_liberados: 1.5 },
      { ok: true, alterados: ['nome'], brindes_atualizados: 0 },
    ]) {
      const amb = gravando(montarResgate(), resposta)
      expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test('P-154: Auth limitando (429) → limite_excedido, sem tentar a senha', async () => {
    const amb = gravando(montarResgate())
    amb.auth.admin.getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' },
    })
    expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: 'limite_excedido' })
    expect(amb.signIns).toHaveLength(0)
  })

  test('P-148: token já encerrado (log_access_srv recusa a sessão) → sessao_encerrada, antes da senha', async () => {
    const amb = gravando(montarResgate())
    amb.deps = {
      ...amb.deps,
      registrarAcesso: criarRegistroDeAcesso(
        amb.deps.sql,
        () => amb.cripto,
        () => amb.sinais,
      ),
    }
    amb.lancar('log_access_srv', 'not_authenticated', '28000')
    expect(await alterar(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.chamadasDe('set_profile_data')).toHaveLength(0)
  })
})

describe('conta dados (S-27): o hash da busca da planilha pelo celular', () => {
  test('celular novo: o hash vai depois da gravação, na sessão do participante; nunca o número', async () => {
    const amb = gravando(montarResgate())
    amb.responder('profile_phone_hash_set', () => ({ data: { ok: true, gravado: true }, error: null }))
    expect((await alterar(amb, entrada())).ok).toBe(true)
    const [chamada] = amb.chamadasDe('profile_phone_hash_set')
    expect(Object.keys(chamada?.args ?? {}).sort()).toEqual(['p_hash', 'p_session_id', 'p_telefone_enc', 'p_user_id'])
    expect(chamada?.args.p_hash).toBe(amb.cripto.hmacCelular('21987654321'))
    // Preso à cifra que acabou de ser gravada (duas trocas ao mesmo tempo não deixam o hash do outro número).
    expect(chamada?.args.p_telefone_enc).toBe(amb.chamadasDe('set_profile_data')[0]?.args.p_telefone_enc)
    expect(chamada?.args.p_user_id).toBe(amb.participante.uid)
    expect(JSON.stringify(amb.chamadas)).not.toContain('21987654321')
  })

  test('sem celular: nenhum hash', async () => {
    const amb = gravando(montarResgate(), { ...GRAVADO, alterados: ['nascimento'], brindes_atualizados: 0 })
    expect((await alterar(amb, semCampo('celular'))).ok).toBe(true)
    expect(amb.chamadasDe('profile_phone_hash_set')).toEqual([])
  })

  test('antes do aplicar (a função não existe): os dados ficam salvos e a falha é registrada, sem o número', async () => {
    const amb = gravando(montarResgate())
    amb.responder('profile_phone_hash_set', () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    }))
    expect((await alterar(amb, entrada())).ok).toBe(true)
    expect(JSON.stringify(amb.registros)).toContain('hash do celular não gravado na troca')
    expect(JSON.stringify(amb.registros)).not.toContain('21987654321')
  })
})
