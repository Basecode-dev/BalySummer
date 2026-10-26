import { describe, expect, test } from 'vitest'
import { falha } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { codigoDoErroSql, codigoDoMotivoSql } from '../nucleo/mapaSql.ts'
import { ehCodigoErro, mensagens } from '../nucleo/mensagens.ts'
import type { Servico } from '../nucleo/servico.ts'
import { contexto, dublesDaModeracao, excecaoSql, okSql, recusaSql, TOKEN } from '../moderacao/dubles.fixture.ts'
import type { RespostaDublada } from '../moderacao/dubles.fixture.ts'
import {
  alertaVisto,
  auditoriaListar,
  configDefinir,
  configListar,
  cursorDaAuditoria,
  entradaAuditoria,
  FUNCOES_SQL_DO_PAINEL as F,
  painel,
} from './index.ts'

async function rodar<S, C extends CodigoErro>(
  servico: Servico<S, C>,
  entrada: unknown,
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: Parameters<typeof dublesDaModeracao>[1] = {},
) {
  const dubles = dublesDaModeracao(respostas, opcoes)
  const r = await servico(dubles.deps, { entrada, token: TOKEN, ctx: contexto() })
  return { r, ...dubles }
}

const argsDe = (rpc: ReturnType<typeof dublesDaModeracao>['rpc'], funcao: string) => {
  const chamadas = rpc.mock.calls.filter(([nome]) => nome === funcao)
  expect(chamadas).toHaveLength(1)
  return chamadas[0]?.[1] ?? {}
}

/** O que a `admin_dashboard` devolve, com lixo que nunca pode sair (ids de pessoa, nome, e-mail). */
const INSTANTANEO = {
  ok: true,
  atualizado_em: '2026-10-25T13:00:00.123456+00:00',
  participantes: { total: 120, hoje: 7, ultimo_id: 'aaaaaaaa-0000-4000-8000-000000000001' },
  cupons: { na_fila: 9, aprovados_hoje: 4, reprovados_hoje: 2, primeiro: { nome: 'Carlos Alberto Mendes' } },
  pontos: { emitidos: 812 },
  resgates: { solicitado: 1, aprovado: 2, separado: 0, enviado: 3, entregue: 5, cancelado: 1, email: 'x@teste.local' },
  estoque_baixo: [
    { premio_id: 3, modelo: 'Mochila', pct_restante: 2.5, nome_do_ultimo: 'Fulano' },
    { premio_id: 4, modelo: 'Garrafa', pct_restante: 4.9 },
  ],
  alertas_nao_vistos: 6,
}

const LISTA_DA_AUDITORIA = {
  itens: [
    {
      id: 905,
      em: '2026-10-25T17:02:10.654321+00:00',
      autor: { nome: 'Ana Maria Ribeiro', papel: 'auditor' },
      acao: 'cupom_aprovado',
      alvo: 'C-123',
      dados: { pontos: 4, risco: 10, cpf: '52998224725', email: 'ana@teste.local' },
      alerta: false,
      visto: null,
    },
    {
      id: 904,
      em: '2026-10-25T17:01:00+00:00',
      autor: 'sistema',
      acao: 'cupom_recebido',
      alvo: 'C-123',
      dados: { pontos: 4, ip_hash: 'a'.repeat(64), nome_completo: 'Carlos Alberto Mendes' },
      alerta: false,
      visto: null,
    },
    {
      id: 903,
      em: '2026-10-25T16:00:00+00:00',
      autor: { nome: 'Bruno Costa', papel: 'gestao' },
      acao: 'papel_alterado',
      alvo: 'Carla Souza Lima',
      dados: { antes: 'leitura', depois: 'auditor' },
      alerta: true,
      visto: { por: 'Diana Prado', em: '2026-10-25T16:30:00+00:00' },
    },
    {
      id: 902,
      em: '2026-10-25T15:00:00+00:00',
      autor: { nome: null, papel: 'auditor' },
      acao: 'premio_editado',
      alvo: 'Mochila Baly Verão',
      dados: null,
      alerta: true,
      visto: { por: null, em: '2026-10-25T15:30:00+00:00' },
    },
  ],
  proximo_antes_de: 902,
}

describe('admin painel (S08-01; D1, D5–D7; S9)', () => {
  test('leitura ou gestão: os números do instantâneo, só agregados; o lixo do banco não sai', async () => {
    const { r, ordem, rpc, auditor, sessao } = await rodar(painel, {}, { [F.painel]: okSql(INSTANTANEO) })
    expect(ordem).toEqual(['sessao', 'papel:gestao,leitura', 'acesso:admin.painel', `sql:${F.painel}`])
    // O ator e a sessão vêm da SessaoVerificada, como p_actor (funções da equipe).
    expect(argsDe(rpc, F.painel)).toEqual({ p_actor: auditor, p_session_id: sessao })
    expect(r).toEqual({
      ok: true,
      dados: {
        atualizado_em: '2026-10-25T13:00:00.123Z',
        participantes: { total: 120, hoje: 7 },
        cupons: { na_fila: 9, aprovados_hoje: 4, reprovados_hoje: 2 },
        pontos: { emitidos: 812 },
        resgates: { solicitado: 1, aprovado: 2, separado: 0, enviado: 3, entregue: 5, cancelado: 1 },
        estoque_baixo: [
          { premio_id: 3, modelo: 'Mochila', pct_restante: 2.5 },
          { premio_id: 4, modelo: 'Garrafa', pct_restante: 4.9 },
        ],
        alertas_nao_vistos: 6,
      },
    })
    const saida = JSON.stringify(r)
    for (const proibido of ['Carlos', 'Fulano', '@teste.local', 'aaaaaaaa-']) expect(saida).not.toContain(proibido)
  })

  test('30 consultas por minuto (recusa devolvida pelo banco) → limite_excedido com aguarde_s', async () => {
    const recusa = okSql({ ok: false, motivo: 'rate_limited', aguarde_s: 41.2 })
    const { r } = await rodar(painel, {}, { [F.painel]: recusa })
    expect(r).toEqual(falha('limite_excedido', { aguarde_s: 42 }))
  })

  test('auditor, logística ou participante (papel recusado no banco) → sem_permissao, sem chamar a função', async () => {
    const { r, rpc } = await rodar(painel, {}, {}, { papel: falha('sem_permissao') })
    expect(r).toEqual(falha('sem_permissao'))
    expect(rpc).not.toHaveBeenCalled()
  })

  test('sessão aal1 → mfa_obrigatorio; o banco também recusa sessão de equipe com mais de 8 h', async () => {
    expect((await rodar(painel, {}, {}, { aal: 'aal1' })).r).toEqual(falha('mfa_obrigatorio'))
    const vencida = await rodar(painel, {}, { [F.painel]: excecaoSql('staff_session_expired', '42501') })
    expect(vencida.r).toEqual(falha('sessao_equipe_expirada'))
  })

  test('resposta fora da forma do banco → erro_interno (nada é inventado)', async () => {
    const { r } = await rodar(painel, {}, { [F.painel]: okSql({ ok: true, atualizado_em: 'ontem' }) })
    expect(r).toEqual(falha('erro_interno'))
  })
})

describe('auditoria listar: dado pessoal aninhado em `dados` também não sai (revisão do Dia 5)', () => {
  test('chave pessoal dentro de objeto ou lista é tirada em qualquer nível; o resto fica', async () => {
    const aninhado = {
      itens: [
        {
          ...LISTA_DA_AUDITORIA.itens[0],
          acao: 'configuracao_alterada',
          dados: {
            chave: 'suporte_url',
            antes: { email: 'ana@teste.local', valor: 1 },
            depois: [{ cpf: '52998224725', ok: true }, 'texto'],
            mais: { lista: [{ nome_completo: 'Carlos Alberto Mendes', ip: '2001:db8::1', n: 2 }] },
          },
        },
      ],
      proximo_antes_de: null,
    }
    const { r } = await rodar(auditoriaListar, {}, { [F.auditoria]: okSql(aninhado) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.itens[0]?.dados).toEqual({
      chave: 'suporte_url',
      antes: { valor: 1 },
      depois: [{ ok: true }, 'texto'],
      mais: { lista: [{ n: 2 }] },
    })
    const saida = JSON.stringify(r)
    for (const proibido of ['52998224725', '@teste.local', 'Mendes', '2001:db8']) expect(saida).not.toContain(proibido)
  })
})

describe('auditoria listar (S08-02; U1/U2)', () => {
  test('autor abreviado com o papel; "sistema" sem nome; visto por quem; cursor opaco para a próxima página', async () => {
    const { r, ordem } = await rodar(
      auditoriaListar,
      { de: '2026-10-25' },
      { [F.auditoria]: okSql(LISTA_DA_AUDITORIA) },
    )
    expect(ordem).toEqual(['sessao', 'papel:gestao,leitura', 'acesso:auditoria.listar', `sql:${F.auditoria}`])
    if (!r.ok) throw new Error(r.erro)
    const [aprovado, recebido, papel, premio] = r.dados.itens
    expect(aprovado).toEqual({
      id: 905,
      em: '2026-10-25T17:02:10.654Z',
      autor: { nome: 'Ana R.', papel: 'auditor' },
      acao: 'cupom_aprovado',
      alvo: 'C-123',
      dados: { pontos: 4, risco: 10 },
      alerta: false,
      visto: null,
    })
    expect(recebido?.autor).toBe('sistema')
    expect(recebido?.dados).toEqual({ pontos: 4 })
    // Alvo que é pessoa da equipe sai abreviado; nome de prêmio sai inteiro.
    expect(papel?.alvo).toBe('Carla L.')
    expect(papel?.visto).toEqual({ por: 'Diana P.', em: '2026-10-25T16:30:00.000Z' })
    expect(premio?.alvo).toBe('Mochila Baly Verão')
    expect(premio?.autor).toEqual({ nome: '(sem nome)', papel: 'auditor' })
    expect(premio?.dados).toEqual({})
    // Contrato v1.5 (U2): `visto.por` é nulo quando quem viu não tem nome cadastrado.
    expect(premio?.visto).toEqual({ por: null, em: '2026-10-25T15:30:00.000Z' })
    expect(r.dados.proximo_cursor).toBe(cursorDaAuditoria(902))
    const saida = JSON.stringify(r)
    for (const proibido of ['52998224725', '@teste.local', 'Ribeiro', 'Mendes', 'Souza', 'a'.repeat(64)]) {
      expect(saida).not.toContain(proibido)
    }
  })

  test('filtros e cursor viram os parâmetros da função; limite padrão 20', async () => {
    const vazia = okSql({ itens: [], proximo_antes_de: null })
    const primeira = await rodar(auditoriaListar, {}, { [F.auditoria]: vazia })
    expect(argsDe(primeira.rpc, F.auditoria)).toEqual({
      p_actor: primeira.auditor,
      p_session_id: primeira.sessao,
      p_de: null,
      p_ate: null,
      p_alertas: false,
      p_pendentes: false,
      p_antes_de: null,
      p_limite: 20,
    })
    expect(primeira.r).toEqual({ ok: true, dados: { itens: [], proximo_cursor: null } })

    const entrada = {
      de: '2026-10-24',
      ate: '2026-10-25',
      alertas: true,
      pendentes: true,
      cursor: cursorDaAuditoria(902),
      limite: 200,
    }
    const seguinte = await rodar(auditoriaListar, entrada, { [F.auditoria]: vazia })
    expect(argsDe(seguinte.rpc, F.auditoria)).toMatchObject({
      p_de: '2026-10-24',
      p_ate: '2026-10-25',
      p_alertas: true,
      p_pendentes: true,
      p_antes_de: 902,
      p_limite: 200,
    })
  })

  test.each([
    ['de depois de ate', { de: '2026-10-26', ate: '2026-10-25' }],
    ['dia que não existe', { de: '2026-02-30' }],
    ['pendentes sem alertas', { pendentes: true }],
    ['limite 500', { limite: 500 }],
    ['limite 0', { limite: 0 }],
    ['cursor adulterado', { cursor: 'dTkwMg==' }],
    ['cursor de outra lista', { cursor: Buffer.from('a902').toString('base64url') }],
    ['campo a mais (ator)', { p_actor: 'aaaaaaaa-0000-4000-8000-000000000001' }],
  ])('%s → entrada_invalida, sem chamar o banco', async (_caso, entrada) => {
    const { r, rpc } = await rodar(auditoriaListar, entrada)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toBe('entrada_invalida')
    expect(rpc).not.toHaveBeenCalled()
  })

  test('o cursor só aceita a forma canônica e percorre ids positivos', () => {
    expect(entradaAuditoria.parse({ cursor: cursorDaAuditoria(1) }).cursor).toBe(1)
    expect(entradaAuditoria.parse({ cursor: cursorDaAuditoria(9_007_199_254_740_991) }).cursor).toBe(
      9_007_199_254_740_991,
    )
    expect(entradaAuditoria.safeParse({ cursor: cursorDaAuditoria(1).concat('A') }).success).toBe(false)
  })

  test('período inválido no banco (invalid_input) → entrada_invalida', async () => {
    const { r } = await rodar(auditoriaListar, {}, { [F.auditoria]: excecaoSql('invalid_input', '22023') })
    expect(r).toEqual(falha('entrada_invalida'))
  })
})

describe('alerta visto (S08-03; U3)', () => {
  test('outra pessoa da gestão marca: {id, visto_em}', async () => {
    const visto = okSql({ id: 77, visto_em: '2026-10-25T18:00:00.5+00:00' })
    const { r, ordem, rpc, auditor, sessao } = await rodar(alertaVisto, { id: 77 }, { [F.alertaVisto]: visto })
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:alerta.visto', `sql:${F.alertaVisto}`])
    expect(argsDe(rpc, F.alertaVisto)).toEqual({ p_actor: auditor, p_session_id: sessao, p_id: 77 })
    expect(r).toEqual({ ok: true, dados: { id: 77, visto_em: '2026-10-25T18:00:00.500Z' } })
  })

  test('quem gerou o alerta → alerta_proprio; linha sem alerta ou inexistente → alerta_nao_encontrado', async () => {
    const proprio = await rodar(alertaVisto, { id: 77 }, { [F.alertaVisto]: excecaoSql('alert_own', '42501') })
    expect(proprio.r).toEqual(falha('alerta_proprio'))
    const ausente = await rodar(alertaVisto, { id: 78 }, { [F.alertaVisto]: excecaoSql('alert_not_found', 'P0002') })
    expect(ausente.r).toEqual(falha('alerta_nao_encontrado'))
  })

  test.each([[{ id: 0 }], [{ id: '77' }], [{}], [{ id: 77, visto_por: 'x' }]])(
    'entrada %j → entrada_invalida, sem chamar o banco',
    async (entrada) => {
      const { r, rpc } = await rodar(alertaVisto, entrada)
      expect(r.ok).toBe(false)
      expect(rpc).not.toHaveBeenCalled()
    },
  )
})

describe('admin config (S-08; pode cair)', () => {
  const PARAMETRO = {
    chave: 'captcha_ativo',
    valor: true,
    tipo: 'boolean',
    aceita_nulo: false,
    minimo: null,
    maximo: null,
    inteiro: null,
    formato: null,
    so_migracao: false,
    descricao: 'Liga o CAPTCHA.',
    atualizado_em: '2026-10-24T10:00:00+00:00',
  }

  test('listar: só gestão; valor, tipo, faixa e so_migracao', async () => {
    const { r, ordem } = await rodar(configListar, {}, { [F.configListar]: okSql([PARAMETRO]) })
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:admin.config.listar', `sql:${F.configListar}`])
    expect(r).toEqual({ ok: true, dados: { itens: [{ ...PARAMETRO, atualizado_em: '2026-10-24T10:00:00.000Z' }] } })
  })

  test('definir: o valor JSON vai como veio; a resposta traz antes e depois', async () => {
    const resposta = okSql({ chave: 'captcha_ativo', antes: true, depois: false })
    const { r, rpc, ordem, auditor, sessao } = await rodar(
      configDefinir,
      { chave: 'captcha_ativo', valor: false },
      { [F.configDefinir]: resposta },
    )
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:admin.config.definir', `sql:${F.configDefinir}`])
    expect(argsDe(rpc, F.configDefinir)).toEqual({
      p_actor: auditor,
      p_session_id: sessao,
      p_chave: 'captcha_ativo',
      p_valor: false,
    })
    expect(r).toEqual({ ok: true, dados: { chave: 'captcha_ativo', antes: true, depois: false } })
  })

  test('parâmetro só por migração → parametro_so_migracao; desconhecido → parametro_desconhecido', async () => {
    const so = await rodar(
      configDefinir,
      { chave: 'max_cupons_dia', valor: 50 },
      { [F.configDefinir]: excecaoSql('setting_migration_only', '42501') },
    )
    expect(so.r).toEqual(falha('parametro_so_migracao'))
    const nenhum = await rodar(
      configDefinir,
      { chave: 'nao_existe', valor: 1 },
      { [F.configDefinir]: excecaoSql('setting_not_found', 'P0002') },
    )
    expect(nenhum.r).toEqual(falha('parametro_desconhecido'))
  })

  test.each(['setting_invalid_type', 'setting_out_of_range'])(
    '%s → entrada_invalida no campo valor (nunca a mensagem do Postgres)',
    async (codigo) => {
      const { r } = await rodar(
        configDefinir,
        { chave: 'captcha_ativo', valor: 'sim' },
        { [F.configDefinir]: excecaoSql(codigo, '22023') },
      )
      expect(r).toEqual(falha('entrada_invalida', { campos: { valor: 'entrada_invalida' } }))
    },
  )

  test.each([
    [{ chave: 'Captcha', valor: true }],
    [{ chave: 'captcha_ativo' }],
    [{ chave: 'captcha_ativo', valor: true, so_migracao: false }],
  ])('entrada %j → entrada_invalida, sem chamar o banco', async (entrada) => {
    const { r, rpc } = await rodar(configDefinir, entrada)
    expect(r.ok).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('S08-V2 Marco Civil: todo serviço do painel registra o acesso antes da função e recusa se ele falhar', () => {
  const casos: readonly [string, Servico<unknown, CodigoErro>, unknown, string][] = [
    ['admin painel', painel, {}, F.painel],
    ['auditoria listar', auditoriaListar, {}, F.auditoria],
    ['alerta visto', alertaVisto, { id: 1 }, F.alertaVisto],
    ['admin config listar', configListar, {}, F.configListar],
    ['admin config definir', configDefinir, { chave: 'captcha_ativo', valor: true }, F.configDefinir],
  ]
  test.each(casos)('%s', async (_nome, servico, entrada, funcao) => {
    const { r, rpc } = await rodar(servico, entrada, { [funcao]: okSql({}) }, { acesso: false })
    expect(r).toEqual(falha('tente_novamente'))
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('S08-V3: todo código SQL desta spec tem código do contrato e mensagem', () => {
  const lancados: readonly [string, CodigoErro][] = [
    ['forbidden', 'sem_permissao'],
    ['staff_session_expired', 'sessao_equipe_expirada'],
    ['mfa_required', 'mfa_obrigatorio'],
    ['not_authenticated', 'sessao_encerrada'],
    ['invalid_input', 'entrada_invalida'],
    ['alert_not_found', 'alerta_nao_encontrado'],
    ['alert_own', 'alerta_proprio'],
    ['setting_not_found', 'parametro_desconhecido'],
    ['setting_migration_only', 'parametro_so_migracao'],
    ['setting_invalid_type', 'entrada_invalida'],
    ['setting_out_of_range', 'entrada_invalida'],
  ]
  test.each(lancados)('%s → %s', (sql, contrato) => {
    const sobrescrita = { not_authenticated: 'sessao_encerrada' } as const
    expect(codigoDoErroSql({ code: 'P0001', message: sql }, sobrescrita)).toBe(contrato)
    expect(ehCodigoErro(contrato)).toBe(true)
    expect(mensagens[contrato].length).toBeGreaterThan(0)
  })

  test('rate_limited devolvido → limite_excedido; 55P03 → tente_novamente', () => {
    expect(codigoDoMotivoSql('rate_limited')).toBe('limite_excedido')
    expect(codigoDoErroSql({ code: '55P03', message: 'canceling statement due to lock timeout' })).toBe(
      'tente_novamente',
    )
  })

  test('recusa devolvida desconhecida → erro_interno (nunca o motivo cru)', async () => {
    const { r } = await rodar(painel, {}, { [F.painel]: recusaSql('motivo_novo') })
    expect(r).toEqual(falha('erro_interno'))
  })
})
