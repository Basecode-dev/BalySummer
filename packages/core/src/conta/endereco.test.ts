import { describe, expect, test } from 'vitest'
import { criarRegistroDeAcesso } from '../nucleo/contadores.ts'
import { contexto, ENDERECO, EMAIL, montarResgate, SENHA, TURNSTILE } from '../resgate/dubles.fixture.ts'
import { cifrarEndereco, decifrarEndereco, hashDoEndereco, resumoDoEndereco } from '../resgate/endereco.ts'
import { esquemaEndereco } from '../resgate/esquemas.ts'
import { ENDERECOS_POR_HORA } from './endereco.ts'
import { conta } from './index.ts'

/** S-11: os brindes em conferência recebem o endereço novo; os que já estão com a logística, não (só contados). */
const GRAVADO = {
  ok: true,
  atualizado_em: '2026-11-04T15:00:00.000Z',
  brindes_liberados: 0,
  brindes_atualizados: 2,
  brindes_com_a_logistica: 1,
}

function entrada(extra: Record<string, unknown> = {}) {
  return { endereco: ENDERECO, senha: SENHA, turnstile: TURNSTILE, ...extra }
}

function definir(amb: ReturnType<typeof montarResgate>, dados: Record<string, unknown>, token?: string | null) {
  return conta.definirEndereco(amb.deps, {
    entrada: dados,
    token: token === undefined ? amb.participante.token : token,
    ctx: contexto(),
  })
}

describe('resumo mascarado do endereço (S-09): sem o número completo, o CEP completo nem o complemento', () => {
  test('tipo e inicial do logradouro, 1º caractere do número, bairro, cidade/UF e metade do CEP', () => {
    const e = { ...esquemaEndereco.parse(ENDERECO), complemento: 'Apto 12' }
    const resumo = resumoDoEndereco(e)
    expect(resumo).toBe('Avenida P***, 1*** · Bela Vista · São Paulo/SP · CEP 01310-***')
    for (const pedaco of ['Paulista', '1578', 'Apto', '01310100', '01310-100']) expect(resumo).not.toContain(pedaco)
    expect(resumoDoEndereco({ ...e, numero: 'S/N' })).toContain(', S/N ·')
  })
})

describe('conta endereco (ler): o resumo mascarado, decifrado no servidor com a AAD do dono', () => {
  test('sem endereço cadastrado: cadastrado false, resumo e data nulos', async () => {
    const amb = montarResgate()
    amb.responder('profile_address', () => ({ data: { endereco_enc: null, atualizado_em: null }, error: null }))
    const r = await conta.endereco(amb.deps, { entrada: {}, token: amb.participante.token, ctx: contexto() })
    expect(r).toEqual({ ok: true, dados: { cadastrado: false, resumo: null, atualizado_em: null } })
  })

  test('com endereço: o resumo mascarado; a cifra e o endereço completo nunca saem', async () => {
    const amb = montarResgate()
    const cifra = cifrarEndereco(amb.cripto, amb.participante.uid, esquemaEndereco.parse(ENDERECO))
    amb.responder('profile_address', () => ({
      data: { endereco_enc: cifra, atualizado_em: '2026-11-04T15:00:00.000Z' },
      error: null,
    }))
    const r = await conta.endereco(amb.deps, { entrada: {}, token: amb.participante.token, ctx: contexto() })
    expect(r).toEqual({
      ok: true,
      dados: {
        cadastrado: true,
        resumo: 'Avenida P***, 1*** · Bela Vista · São Paulo/SP · CEP 01310-***',
        atualizado_em: '2026-11-04T15:00:00.000Z',
      },
    })
    expect(JSON.stringify(r)).not.toContain(cifra)
  })

  test('cifra de outra conta (AAD diferente) não abre: resumo nulo e o registro, sem dado pessoal', async () => {
    const amb = montarResgate()
    const alheia = cifrarEndereco(amb.cripto, amb.gestao.uid, esquemaEndereco.parse(ENDERECO))
    amb.responder('profile_address', () => ({ data: { endereco_enc: alheia, atualizado_em: null }, error: null }))
    const r = await conta.endereco(amb.deps, { entrada: {}, token: amb.participante.token, ctx: contexto() })
    expect(r).toEqual({ ok: true, dados: { cadastrado: true, resumo: null, atualizado_em: null } })
    expect(amb.registros.some((x) => x.detalhe === 'endereco_nao_decifrado')).toBe(true)
  })

  test('sessão encerrada → sessao_encerrada; campo a mais → entrada_invalida', async () => {
    const amb = montarResgate()
    amb.lancar('profile_address', 'not_authenticated', '28000')
    const ler = (e: Record<string, unknown>) =>
      conta.endereco(amb.deps, { entrada: e, token: amb.participante.token, ctx: contexto() })
    expect(await ler({})).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(await ler({ user_id: amb.gestao.uid })).toEqual({ ok: false, erro: 'entrada_invalida' })
  })
})

describe('conta endereco definir (S-09): Turnstile, senha de novo, endereço cifrado pelo servidor', () => {
  test('caminho feliz: resumo mascarado e as contagens dos brindes; a função recebe a cifra e o HMAC do servidor', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({ data: GRAVADO, error: null }))
    const r = await definir(amb, entrada())
    expect(r).toEqual({
      ok: true,
      dados: {
        resumo: 'Avenida P***, 1*** · Bela Vista · São Paulo/SP · CEP 01310-***',
        atualizado_em: '2026-11-04T15:00:00.000Z',
        brindes_liberados: 0,
        brindes_atualizados: 2,
        brindes_com_a_logistica: 1,
      },
    })
    const [chamada] = amb.chamadasDe('set_profile_address')
    const args = chamada?.args ?? {}
    expect(args.p_user_id).toBe(amb.participante.uid)
    expect(args.p_session_id).toBe(amb.participante.sid)
    const endereco = esquemaEndereco.parse(ENDERECO)
    // A mesma AAD das concessões: o banco copia a cifra para os brindes sem decifrar.
    expect(decifrarEndereco(amb.cripto, amb.participante.uid, String(args.p_endereco_enc))).toEqual({
      ...endereco,
      referencia: null,
    })
    expect(args.p_endereco_hash).toBe(hashDoEndereco(amb.sinais, endereco))
    expect(Object.keys(args).sort()).toEqual(['p_endereco_enc', 'p_endereco_hash', 'p_session_id', 'p_user_id'].sort())
    expect(amb.acessos).toEqual(['conta.definirEndereco'])
    for (const pedaco of ['Paulista', '1578', 'Apto 12', '01310100']) expect(JSON.stringify(r)).not.toContain(pedaco)
  })

  test('S-11: sem nenhum brinde, as contagens voltam 0; contagem negativa ou de outro tipo → erro_interno', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({
      data: { ...GRAVADO, brindes_atualizados: 0, brindes_com_a_logistica: 0 },
      error: null,
    }))
    expect(await definir(amb, entrada())).toMatchObject({
      ok: true,
      dados: { brindes_atualizados: 0, brindes_com_a_logistica: 0 },
    })
    for (const contagem of [-1, 1.5, '1', null]) {
      amb.responder('set_profile_address', () => ({
        data: { ...GRAVADO, brindes_com_a_logistica: contagem },
        error: null,
      }))
      expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test('S-11, janela do deploy: o site novo antes da perfil_editavel (resposta antiga, sem a contagem) → salvo, 0', async () => {
    // Na produção o site entra no ar no merge e a migração só no `aplicar`: a função antiga grava o endereço e responde
    // sem `brindes_com_a_logistica`. O endereço foi salvo; responder erro faria a pessoa tentar de novo à toa.
    const amb = montarResgate()
    const antiga = Object.fromEntries(Object.entries(GRAVADO).filter(([k]) => k !== 'brindes_com_a_logistica'))
    amb.responder('set_profile_address', () => ({ data: { ...antiga, brindes_atualizados: 0 }, error: null }))
    expect(await definir(amb, entrada())).toEqual({
      ok: true,
      dados: {
        resumo: 'Avenida P***, 1*** · Bela Vista · São Paulo/SP · CEP 01310-***',
        atualizado_em: '2026-11-04T15:00:00.000Z',
        brindes_liberados: 0,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 0,
      },
    })
  })

  test('S-12 (regulamento vs3): o endereço completa o perfil e o banco libera os brindes que esperavam', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({ data: { ...GRAVADO, brindes_liberados: 3 }, error: null }))
    expect(await definir(amb, entrada())).toMatchObject({ ok: true, dados: { brindes_liberados: 3 } })
    for (const contagem of [-1, 1.5, '1', null]) {
      amb.responder('set_profile_address', () => ({ data: { ...GRAVADO, brindes_liberados: contagem }, error: null }))
      expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test('sem Turnstile → captcha_invalido; nada mais roda (nem a senha)', async () => {
    const amb = montarResgate()
    const semToken = Object.fromEntries(Object.entries(entrada()).filter(([campo]) => campo !== 'turnstile'))
    expect(await definir(amb, semToken)).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.chamadas).toHaveLength(0)
  })

  test('o Turnstile pedido é o da ação endereco', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({ data: GRAVADO, error: null }))
    await definir(amb, entrada())
    expect(amb.deps.turnstile).toHaveBeenCalledWith(expect.objectContaining({ acao: 'endereco' }))
  })

  test('endereço incompleto → entrada_invalida com endereco_incompleto no campo; nada roda', async () => {
    const amb = montarResgate()
    const r = await definir(amb, entrada({ endereco: { ...ENDERECO, cep: '123' } }))
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { 'endereco.cep': 'endereco_incompleto' } })
    expect(amb.chamadas).toHaveLength(0)
  })

  test('do cliente nunca vêm cifra, hash nem user_id: campo a mais → entrada_invalida', async () => {
    const amb = montarResgate()
    for (const extra of [{ user_id: amb.participante.uid }, { endereco_enc: 'v1:a:b:c' }, { endereco_hash: 'a' }]) {
      expect((await definir(amb, entrada(extra))).ok).toBe(false)
    }
    expect(amb.chamadasDe('set_profile_address')).toHaveLength(0)
  })

  test('a reautenticação usa o e-mail da conta da sessão e encerra a sessão nova na hora', async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({ data: GRAVADO, error: null }))
    await definir(amb, entrada())
    expect(amb.signIns).toEqual([{ email: EMAIL, password: SENHA }])
    expect(amb.signOuts).toHaveLength(1)
    expect(amb.signOuts[0]?.token).toMatch(/^nova-/)
    expect(amb.signOuts[0]?.escopo).toBe('local')
    expect(amb.signOuts.some((s) => s.token === amb.participante.token)).toBe(false)
  })

  test('token sem a senha certa → senha_incorreta; nada é gravado; a senha não vaza', async () => {
    const amb = montarResgate()
    const senhaErrada = 'senhaRoubada999'
    const r = await definir(amb, entrada({ senha: senhaErrada }))
    expect(r).toEqual({ ok: false, erro: 'senha_incorreta' })
    expect(amb.chamadasDe('set_profile_address')).toHaveLength(0)
    expect(JSON.stringify(r)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.registros)).not.toContain(senhaErrada)
    expect(JSON.stringify(amb.chamadas)).not.toContain(senhaErrada)
  })

  test('5 senhas erradas → acesso_bloqueado com aguarde_s; a 6ª nem chama o Auth', async () => {
    const amb = montarResgate()
    const respostas = []
    for (let i = 0; i < 5; i++) respostas.push(await definir(amb, entrada({ senha: `errada${String(i)}x` })))
    expect(respostas.slice(0, 4).every((r) => !r.ok && r.erro === 'senha_incorreta')).toBe(true)
    expect(respostas[4]).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    const chamadasAntes = amb.signIns.length
    const sexta = await definir(amb, entrada())
    expect(sexta).toMatchObject({ ok: false, erro: 'acesso_bloqueado' })
    expect(sexta.ok ? 0 : (sexta.aguarde_s ?? 0)).toBeGreaterThan(0)
    expect(amb.signIns).toHaveLength(chamadasAntes)
  })

  test('conta bloqueada → conta_restrita; sessão encerrada → sessao_encerrada; sem token → nao_autenticado', async () => {
    const amb = montarResgate()
    amb.lancar('set_profile_address', 'account_blocked', '42501')
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'conta_restrita' })
    amb.lancar('set_profile_address', 'not_authenticated', '28000')
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(await definir(amb, entrada(), null)).toEqual({ ok: false, erro: 'nao_autenticado' })
  })

  test.each([
    ['address_required', 'endereco_incompleto'],
    ['invalid_input', 'entrada_invalida'],
    ['profile_not_found', 'sem_permissao'],
  ])('%s → %s', async (sql, contrato) => {
    const amb = montarResgate()
    amb.lancar('set_profile_address', sql)
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: contrato })
  })

  test('P-154: Auth limitando (429) → limite_excedido; trava ocupada (55P03) → tente_novamente', async () => {
    const amb = montarResgate()
    amb.auth.admin.getUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit' },
    })
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'limite_excedido' })
    expect(amb.signIns).toHaveLength(0)
    amb.lancar('set_profile_address', 'canceling statement due to lock timeout', '55P03')
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'tente_novamente' })
  })

  test(`limite de ${String(ENDERECOS_POR_HORA)} gravações por hora, contado pelo serviço, com o HMAC do usuário`, async () => {
    const amb = montarResgate()
    amb.responder('set_profile_address', () => ({ data: GRAVADO, error: null }))
    const respostas = []
    for (let i = 0; i <= ENDERECOS_POR_HORA; i++) respostas.push(await definir(amb, entrada()))
    expect(respostas.slice(0, ENDERECOS_POR_HORA).every((r) => r.ok)).toBe(true)
    expect(respostas[ENDERECOS_POR_HORA]).toMatchObject({ ok: false, erro: 'limite_excedido' })
    const chaves = new Set(amb.chamadasDe('rate_hit_srv').map((c) => String(c.args.p_chave)))
    expect(chaves).toEqual(new Set([amb.sinais.chave('endereco', amb.participante.uid)]))
  })

  test('P-148: token já encerrado (log_access_srv recusa a sessão) → sessao_encerrada, antes da senha', async () => {
    const amb = montarResgate()
    amb.deps = {
      ...amb.deps,
      registrarAcesso: criarRegistroDeAcesso(
        amb.deps.sql,
        () => amb.cripto,
        () => amb.sinais,
      ),
    }
    amb.lancar('log_access_srv', 'not_authenticated', '28000')
    expect(await definir(amb, entrada())).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(amb.signIns).toHaveLength(0)
    expect(amb.chamadasDe('set_profile_address')).toHaveLength(0)
  })
})
