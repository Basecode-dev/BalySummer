import { describe, expect, test } from 'vitest'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { contexto as contextoDaEquipe, montarEquipe } from '../admin/dubles.fixture.ts'
import { falha } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import type { Dependencias } from '../nucleo/servico.ts'
import { argsDe, contexto, dublesDaModeracao, excecaoSql, okSql, TOKEN } from '../moderacao/dubles.fixture.ts'
import type { RespostaDublada } from '../moderacao/dubles.fixture.ts'
import { FUNCOES_SQL_DO_PAINEL as F, IDADES_DA_FILA, resumo, saidaResumo } from './index.ts'

async function rodar(
  entrada: unknown,
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: Parameters<typeof dublesDaModeracao>[1] = {},
) {
  const dubles = dublesDaModeracao(respostas, opcoes)
  const r = await resumo(dubles.deps, { entrada, token: TOKEN, ctx: contexto() })
  return { r, ...dubles }
}

// ── O que a `admin_resumo` devolve (horários no formato do jsonb) e o que o serviço entrega ──────────────────────

const BRINDE = {
  premio_id: 7,
  nome: 'Ioiô Baly',
  modelo: 'Ioiô azul',
  faixa_pontos: 50,
  ativo: true,
  disponivel: 4,
  em_conferencia: 2,
  com_logistica: 3,
  enviados: 5,
  entregues: 9,
  cancelados: 1,
  estoque_total: 100,
  // Mais concessões que unidades: o contrato deixa o restante negativo.
  estoque_restante: -2,
}
const PRAZOS = { em_dia: 6, ate_7_dias: 2, ate_3_dias: 1, atrasados: 1 }
const HOJE = {
  cadastros: 12,
  cupons_enviados: 30,
  cupons_aprovados: 20,
  cupons_recusados: 5,
  pontos_creditados: 80,
  brindes_concedidos: 3,
  resgates_confirmados: 2,
  resgates_enviados: 1,
  resgates_entregues: 0,
}
const DIAS = ['2026-11-10', '2026-11-11', '2026-11-12'] as const
const HORAS = Array.from({ length: 24 }, (_, hora) => ({ hora, cupons: hora % 5 }))
const IDADES = IDADES_DA_FILA.map((faixa, i) => ({ faixa, total: 10 - i }))

const COMPLETA = {
  ok: true,
  visao: 'completa',
  atualizado_em: '2026-11-12T13:00:00.123456+00:00',
  noturno_em: '2026-11-12T06:10:00+00:00',
  hoje: HOJE,
  totais: {
    participantes: 1200,
    participantes_com_cupom: 800,
    cupons_enviados: 3000,
    cupons_aprovados: 2500,
    cupons_recusados: 300,
    pontos_creditados: 9000,
    brindes_concedidos: 120,
    brindes_entregues: 80,
  },
  serie: DIAS.map((dia) => ({ ...HOJE, dia })),
  fila: { total: 40, mais_antigo_em: '2026-11-03T12:00:00.5-03:00', por_idade: IDADES, fora_do_prazo: 6 },
  analise: { decisoes_7d: 700, taxa_aprovacao_7d: 88.5, mediana_horas_7d: 20.5, p90_horas_7d: 70 },
  equipe_7d: [{ nome: 'Ana R.', papel: 'auditor', aprovados: 300, recusados: 40 }],
  participantes_por_uf: [
    { uf: 'SP', total: 700 },
    { uf: null, total: 12 },
  ],
  pontos_por_faixa: [
    { de: 0, ate: 49, participantes: 900 },
    { de: 50, ate: null, participantes: 300 },
  ],
  funil: {
    cadastros: 1200,
    com_cupom: 800,
    com_aprovado: 700,
    atingiram_faixa: 300,
    confirmaram_resgate: 200,
    receberam_brinde: 80,
  },
  produtos: [{ sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', quantidade: 4000, cupons: 1500 }],
  horarios: HORAS,
  lojas_por_uf: [{ uf: 'SP', cupons: 2000 }],
  documentos: { nfce: 2400, nfe: 100 },
  brindes_por_faixa: [BRINDE],
  prazos: PRAZOS,
}

const RESGATES_HOJE = { resgates_confirmados: 2, resgates_enviados: 1, resgates_entregues: 0 }
const LOGISTICA = {
  ok: true,
  visao: 'logistica',
  atualizado_em: '2026-11-12T13:00:00+00:00',
  noturno_em: null,
  hoje: RESGATES_HOJE,
  serie: DIAS.map((dia) => ({ dia, ...RESGATES_HOJE })),
  pedidos: { em_conferencia: 2, aprovado: 3, separado: 1, enviado: 5, entregue: 9 },
  brindes_por_faixa: [BRINDE],
  prazos: PRAZOS,
}

/** A saída esperada: a mesma forma, sem o `ok`, com os horários em ISO (UTC). */
const semOk = (resposta: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(resposta).filter(([chave]) => chave !== 'ok'))
const COMPLETA_SAIDA = {
  ...semOk(COMPLETA),
  atualizado_em: '2026-11-12T13:00:00.123Z',
  noturno_em: '2026-11-12T06:10:00.000Z',
  // S-18: sem a fila por dia útil no banco (antes do `aplicar`), nula; a tela usa as faixas.
  fila: { ...COMPLETA.fila, mais_antigo_em: '2026-11-03T15:00:00.500Z', por_dia: null },
  // S-13: sem a chave no banco, a faixa sai como comum.
  brindes_por_faixa: [{ ...BRINDE, por_modelo: false }],
  prazos_por_dia: null,
}
const LOGISTICA_SAIDA = {
  ...semOk(LOGISTICA),
  atualizado_em: '2026-11-12T13:00:00.000Z',
  brindes_por_faixa: [{ ...BRINDE, por_modelo: false }],
  prazos_por_dia: null,
}

/** S-18: a fila por dia útil (de 0 até o mais antigo) e os prazos por dia (negativo: atrasado). */
const POR_DIA = [0, 1, 2, 3].map((dias_uteis) => ({ dias_uteis, total: 4 - dias_uteis }))
const PRAZOS_POR_DIA = [-2, -1, 0, 1, 30].map((dias) => ({ dias, total: dias === 0 ? 0 : 2 }))

describe('admin resumo: as duas visões passam inteiras, sem o ok e com os horários em ISO', () => {
  test('visão completa (auditor, gestão, leitura): a forma inteira do contrato', async () => {
    const { r, ordem, rpc, auditor, sessao } = await rodar({}, { [F.resumo]: okSql(COMPLETA) })
    // Os quatro papéis entram; o acesso é registrado (Marco Civil) antes da função.
    expect(ordem).toEqual([
      'sessao',
      'papel:auditor,gestao,leitura,logistica',
      'acesso:admin.resumo',
      'sql:admin_resumo',
    ])
    // Só o ator e a sessão da SessaoVerificada, como p_actor (funções da equipe); nada vem do cliente.
    expect(argsDe(rpc, F.resumo)).toEqual({ p_actor: auditor, p_session_id: sessao })
    expect(r).toEqual({ ok: true, dados: COMPLETA_SAIDA })
    expect(saidaResumo.safeParse(COMPLETA_SAIDA).success).toBe(true)
  })

  // 25/11: a estoque_por_modelo (S-13, 23/11) passou a mandar `por_modelo` em cada brinde por faixa, o esquema estrito
  // recusava a chave e o Resumo inteiro caía em erro_interno na produção ("Algo deu errado").
  test('S-13: o brinde por faixa com por_modelo passa nas duas visões; sem a chave (banco antigo), vale falso', async () => {
    const comModelo = { ...COMPLETA, brindes_por_faixa: [{ ...BRINDE, por_modelo: true }] }
    const completa = await rodar({}, { [F.resumo]: okSql(comModelo) })
    expect(completa.r).toMatchObject({ ok: true, dados: { brindes_por_faixa: [{ premio_id: 7, por_modelo: true }] } })
    const logistica = await rodar(
      {},
      { [F.resumo]: okSql({ ...LOGISTICA, brindes_por_faixa: [{ ...BRINDE, por_modelo: true }] }) },
    )
    expect(logistica.r).toMatchObject({ ok: true, dados: { brindes_por_faixa: [{ por_modelo: true }] } })
    const antigo = await rodar({}, { [F.resumo]: okSql(COMPLETA) })
    expect(antigo.r).toMatchObject({ ok: true, dados: { brindes_por_faixa: [{ por_modelo: false }] } })
  })

  test('visão da logística: só pedidos, brindes por faixa, prazos e a série dela', async () => {
    const { r } = await rodar({}, { [F.resumo]: okSql(LOGISTICA) })
    expect(r).toEqual({ ok: true, dados: LOGISTICA_SAIDA })
    if (!r.ok) throw new Error(r.erro)
    expect(Object.keys(r.dados).sort()).toEqual(
      [
        'atualizado_em',
        'brindes_por_faixa',
        'hoje',
        'noturno_em',
        'pedidos',
        'prazos',
        'prazos_por_dia',
        'serie',
        'visao',
      ].sort(),
    )
  })

  // S-18 (26/11): dias únicos no lugar das faixas. As chaves novas chegam junto com as antigas (o site sobe antes do
  // `aplicar`): sem elas, nulas; com elas, em ordem.
  test('S-18: a fila por dia útil e os prazos por dia passam nas duas visões, em ordem', async () => {
    const novo = {
      ...COMPLETA,
      fila: { ...COMPLETA.fila, por_dia: [...POR_DIA].reverse() },
      prazos_por_dia: [...PRAZOS_POR_DIA].reverse(),
    }
    const completa = await rodar({}, { [F.resumo]: okSql(novo) })
    if (!completa.r.ok || completa.r.dados.visao !== 'completa') throw new Error('esperava a visão completa')
    expect(completa.r.dados.fila.por_dia).toEqual(POR_DIA)
    expect(completa.r.dados.prazos_por_dia).toEqual(PRAZOS_POR_DIA)
    // As faixas antigas continuam (o banco manda as duas formas).
    expect(completa.r.dados.fila.por_idade).toEqual(IDADES)

    const logistica = await rodar({}, { [F.resumo]: okSql({ ...LOGISTICA, prazos_por_dia: PRAZOS_POR_DIA }) })
    if (!logistica.r.ok) throw new Error(logistica.r.erro)
    expect(logistica.r.dados.prazos_por_dia).toEqual(PRAZOS_POR_DIA)

    const vazia = await rodar({}, { [F.resumo]: okSql({ ...COMPLETA, fila: { ...COMPLETA.fila, por_dia: [] } }) })
    if (!vazia.r.ok || vazia.r.dados.visao !== 'completa') throw new Error('esperava a visão completa')
    expect(vazia.r.dados.fila.por_dia).toEqual([])
  })

  test('S-18: a série da campanha inteira (120 dias fechados e hoje) passa, do mais antigo ao mais novo', async () => {
    const dias = Array.from({ length: 121 }, (_, i) => ({
      ...HOJE,
      dia: new Date(Date.UTC(2026, 10, 5 + i)).toISOString().slice(0, 10),
    }))
    const { r } = await rodar({}, { [F.resumo]: okSql({ ...COMPLETA, serie: [...dias].reverse() }) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.serie.map((d) => d.dia)).toEqual(dias.map((d) => d.dia))
  })

  test('antes do 1º cálculo da madrugada (noturno_em nulo), fila vazia e sem base para as taxas: passa', async () => {
    const vazia = {
      ...COMPLETA,
      noturno_em: null,
      serie: [],
      fila: { ...COMPLETA.fila, total: 0, mais_antigo_em: null, por_idade: IDADES.map((i) => ({ ...i, total: 0 })) },
      analise: { decisoes_7d: 0, taxa_aprovacao_7d: null, mediana_horas_7d: null, p90_horas_7d: null },
      equipe_7d: [],
      produtos: [],
    }
    const { r } = await rodar({}, { [F.resumo]: okSql(vazia) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados).toMatchObject({ noturno_em: null, serie: [], fila: { total: 0, mais_antigo_em: null } })
  })

  test('as listas que a tela lê por posição saem na ordem do contrato (série, horas de 0 a 23, idades da fila)', async () => {
    const embaralhada = {
      ...COMPLETA,
      serie: [...COMPLETA.serie].reverse(),
      horarios: [...HORAS.slice(12), ...HORAS.slice(0, 12)],
      fila: { ...COMPLETA.fila, por_idade: [...IDADES].reverse() },
    }
    const { r } = await rodar({}, { [F.resumo]: okSql(embaralhada) })
    if (!r.ok || r.dados.visao !== 'completa') throw new Error('esperava a visão completa')
    expect(r.dados.serie.map((d) => d.dia)).toEqual([...DIAS])
    expect(r.dados.horarios.map((h) => h.hora)).toEqual(HORAS.map((h) => h.hora))
    expect(r.dados.fila.por_idade.map((f) => f.faixa)).toEqual([...IDADES_DA_FILA])

    const logistica = await rodar({}, { [F.resumo]: okSql({ ...LOGISTICA, serie: [...LOGISTICA.serie].reverse() }) })
    if (!logistica.r.ok) throw new Error(logistica.r.erro)
    expect(logistica.r.dados.serie.map((d) => d.dia)).toEqual([...DIAS])
  })
})

describe('admin resumo: o contrato é estrito; resposta fora da forma → erro_interno (nada é inventado)', () => {
  test.each([
    ['campo novo no topo', { ...COMPLETA, campo_novo: 1 }, '(raiz) +campo_novo'],
    ['campo a mais dentro de totais', { ...COMPLETA, totais: { ...COMPLETA.totais, extra: 1 } }, 'totais +extra'],
    [
      'campo a mais num brinde por faixa',
      { ...COMPLETA, brindes_por_faixa: [{ ...BRINDE, reservado: 3 }] },
      'brindes_por_faixa.0 +reservado',
    ],
    ['dado pessoal plantado na fila', { ...COMPLETA, fila: { ...COMPLETA.fila, cpf: '52998224725' } }, 'fila +cpf'],
    // A logística nunca recebe número da visão completa, nem que o banco mande.
    ['a logística com os totais da visão completa', { ...LOGISTICA, totais: COMPLETA.totais }, '(raiz) +totais'],
  ])('%s', async (_caso, resposta, onde) => {
    const { r, deps } = await rodar({}, { [F.resumo]: okSql(resposta) })
    expect(r).toEqual(falha('erro_interno'))
    // O registro diz onde (só nomes de campo), nunca o valor.
    expect(deps.falhou).toHaveBeenCalledWith({
      servico: 'admin.resumo',
      etapa: 'execucao',
      detalhe: `resumo_fora_da_forma unrecognized_keys ${onde}`,
    })
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain('52998224725')
  })

  const horasSemA23 = HORAS.slice(0, 23)
  const horaRepetida = [...HORAS.slice(0, 23), { hora: 0, cupons: 1 }]
  // S-18: 202 dias diferentes (o contrato aceita no máximo 201: 200 fechados e hoje).
  const dias202 = Array.from({ length: 202 }, (_, i) => ({
    ...HOJE,
    dia: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
  }))
  test.each([
    ['sem o ok', { ...COMPLETA, ok: undefined }],
    ['ok falso sem motivo', { ...COMPLETA, ok: false }],
    ['visão desconhecida', { ...COMPLETA, visao: 'gestao' }],
    ['sem visão', { ...COMPLETA, visao: undefined }],
    ['horário que não é data', { ...COMPLETA, atualizado_em: 'ontem' }],
    ['mais antigo da fila que não é data', { ...COMPLETA, fila: { ...COMPLETA.fila, mais_antigo_em: '03/11' } }],
    ['contagem negativa', { ...COMPLETA, hoje: { ...HOJE, cadastros: -1 } }],
    ['contagem fracionada', { ...COMPLETA, totais: { ...COMPLETA.totais, participantes: 1.5 } }],
    ['faltando um campo', { ...COMPLETA, documentos: { nfce: 1 } }],
    ['23 horas', { ...COMPLETA, horarios: horasSemA23 }],
    ['hora repetida', { ...COMPLETA, horarios: horaRepetida }],
    ['dia repetido na série', { ...COMPLETA, serie: [...COMPLETA.serie, COMPLETA.serie[0]] }],
    ['série com 202 dias', { ...COMPLETA, serie: dias202 }],
    [
      'dia útil repetido na fila',
      { ...COMPLETA, fila: { ...COMPLETA.fila, por_dia: [...POR_DIA, { dias_uteis: 0, total: 1 }] } },
    ],
    ['dia útil negativo na fila', { ...COMPLETA, fila: { ...COMPLETA.fila, por_dia: [{ dias_uteis: -1, total: 1 }] } }],
    ['dia de prazo repetido', { ...COMPLETA, prazos_por_dia: [...PRAZOS_POR_DIA, { dias: 1, total: 1 }] }],
    ['dia de prazo fracionado', { ...LOGISTICA, prazos_por_dia: [{ dias: 1.5, total: 1 }] }],
    [
      'campo a mais num dia da fila',
      { ...COMPLETA, fila: { ...COMPLETA.fila, por_dia: [{ dias_uteis: 0, total: 1, x: 1 }] } },
    ],
    [
      'faixa de idade repetida',
      { ...COMPLETA, fila: { ...COMPLETA.fila, por_idade: [...IDADES.slice(0, 4), IDADES[0]] } },
    ],
    ['UF minúscula', { ...COMPLETA, lojas_por_uf: [{ uf: 'sp', cupons: 1 }] }],
    ['taxa acima de 100', { ...COMPLETA, analise: { ...COMPLETA.analise, taxa_aprovacao_7d: 100.5 } }],
    ['logística sem pedidos', { ...LOGISTICA, pedidos: undefined }],
    ['resposta nula', null],
    ['lista no lugar do objeto', [COMPLETA]],
  ])('%s', async (_caso, resposta) => {
    const { r, deps } = await rodar({}, { [F.resumo]: okSql(resposta) })
    expect(r).toEqual(falha('erro_interno'))
    expect(deps.falhou).toHaveBeenCalled()
  })
})

describe('admin resumo: limite, sessão e erros do banco', () => {
  test('consultas demais (recusa devolvida rate_limited) → limite_excedido com aguarde_s', async () => {
    const recusa = okSql({ ok: false, motivo: 'rate_limited', aguarde_s: 41.2 })
    const { r } = await rodar({}, { [F.resumo]: recusa })
    expect(r).toEqual(falha('limite_excedido', { aguarde_s: 42 }))
  })

  test('sessão aal1 → mfa_obrigatorio, sem conferir papel nem chamar a função', async () => {
    const { r, rpc, ordem } = await rodar({}, {}, { aal: 'aal1' })
    expect(r).toEqual(falha('mfa_obrigatorio'))
    expect(ordem).toEqual(['sessao'])
    expect(rpc).not.toHaveBeenCalled()
  })

  test('o registro de acesso falhou (Marco Civil) → tente_novamente, sem chamar a função', async () => {
    const { r, rpc } = await rodar({}, { [F.resumo]: okSql(COMPLETA) }, { acesso: false })
    expect(r).toEqual(falha('tente_novamente'))
    expect(rpc).not.toHaveBeenCalled()
  })

  const errosDoBanco: readonly [string, RespostaSql, CodigoErro][] = [
    ['papel recusado de novo no banco', excecaoSql('forbidden', '42501'), 'sem_permissao'],
    ['sessão da equipe com mais de 8 h', excecaoSql('staff_session_expired', '42501'), 'sessao_equipe_expirada'],
    ['sessão encerrada', excecaoSql('not_authenticated', '28000'), 'sessao_encerrada'],
    [
      'trava esperou demais no banco',
      excecaoSql('canceling statement due to lock timeout', '55P03'),
      'tente_novamente',
    ],
  ]
  test.each(errosDoBanco)('%s → %s', async (_caso, resposta, codigo) => {
    const { r } = await rodar({}, { [F.resumo]: resposta })
    expect(r).toEqual(falha(codigo))
  })

  test.each([[{ visao: 'completa' }], [{ p_actor: 'aaaaaaaa-0000-4000-8000-000000000001' }], [null], ['x']])(
    'entrada %j → entrada_invalida, sem chamar o banco (a visão nunca vem do cliente)',
    async (entrada) => {
      const { r, rpc } = await rodar(entrada)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.erro).toBe('entrada_invalida')
      expect(rpc).not.toHaveBeenCalled()
    },
  )
})

describe('admin resumo: papéis pelo conferidor de verdade (papel_srv no dublê do banco da equipe)', () => {
  /** O dublê da equipe com a `admin_resumo`: a visão sai do papel de quem pede, como no banco. */
  function comResumo(eq: ReturnType<typeof montarEquipe>) {
    const chamadas: string[] = []
    const rpc: Dependencias['sql']['rpc'] = (funcao, args) => {
      if (funcao !== F.resumo) return eq.deps.sql.rpc(funcao, args)
      chamadas.push(String(args.p_actor))
      const papel = eq.papeis.get(String(args.p_actor))?.papel
      const resposta: RespostaSql = okSql(papel === 'logistica' ? LOGISTICA : COMPLETA)
      return Promise.resolve(resposta)
    }
    const deps: Dependencias = { ...eq.deps, sql: { rpc } }
    return {
      chamadas,
      chamar: (token: string) => resumo(deps, { entrada: {}, token, ctx: contextoDaEquipe() }),
    }
  }

  test.each([
    ['auditor', 'completa'],
    ['gestao', 'completa'],
    ['leitura', 'completa'],
    ['logistica', 'logistica'],
  ] as const)('%s (aal2, TOTP) entra e recebe a visão %s; o acesso fica registrado', async (papel, visao) => {
    const eq = montarEquipe()
    const { chamar, chamadas } = comResumo(eq)
    const uid = eq.membro(`${papel}@teste.local`, papel)
    const r = await chamar(eq.sessao(uid, 'aal2'))
    expect(r.ok && r.dados.visao).toBe(visao)
    expect(chamadas).toEqual([uid])
    expect(eq.acessos).toEqual([{ uid, rota: 'admin.resumo' }])
  })

  test('participante (mesmo com aal2) → sem_permissao, sem chamar a função', async () => {
    const eq = montarEquipe()
    const { chamar, chamadas } = comResumo(eq)
    const pedro = eq.participante('pedro@teste.local', '11144477735')
    expect(await chamar(eq.sessao(pedro, 'aal2'))).toEqual(falha('sem_permissao'))
    expect(chamadas).toEqual([])
  })

  test('equipe com aal1 → mfa_obrigatorio; papel revogado → sem_permissao', async () => {
    const eq = montarEquipe()
    const { chamar, chamadas } = comResumo(eq)
    const ana = eq.membro('ana@teste.local', 'auditor')
    expect(await chamar(eq.sessao(ana, 'aal1'))).toEqual(falha('mfa_obrigatorio'))
    const linha = eq.papeis.get(ana)
    if (linha === undefined) throw new Error('membro de teste')
    linha.revogado_em = new Date().toISOString()
    expect(await chamar(eq.sessao(ana, 'aal2'))).toEqual(falha('sem_permissao'))
    expect(chamadas).toEqual([])
  })
})
