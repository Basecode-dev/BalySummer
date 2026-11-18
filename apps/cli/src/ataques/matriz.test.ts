import { describe, expect, test } from 'vitest'
import { contemCpf } from './cpf.ts'
import {
  argumentosDeEntrada,
  ASSINATURAS_APAGADAS,
  LEITURAS_PERMITIDAS,
  avisosDasListas,
  classeDaLinha,
  classificarFuncao,
  classificarTabela,
  ehRecusaDePermissao,
  formatarMatriz,
  PENDENTES_DE_CONVERSAO,
  resumir,
} from './matriz.ts'
import type {
  FuncaoDoCatalogo,
  LinhaDaMatriz,
  Listas,
  RespostaDaApi,
  ResultadoDaMatriz,
  TabelaDoCatalogo,
} from './matriz.ts'

const recusaAnon: RespostaDaApi = {
  status: 401,
  codigo: '42501',
  mensagem: 'permission denied for function submit_receipt',
}
const recusaLogado: RespostaDaApi = { status: 403, codigo: '42501', mensagem: 'permission denied for table settings' }

function funcao(parcial: Partial<FuncaoDoCatalogo> = {}): FuncaoDoCatalogo {
  return {
    nome: 'f',
    assinatura: 'f(p_id bigint)',
    argumentos: ['p_id'],
    volatil: true,
    executavel: { anon: false, authenticated: false, service_role: true },
    ...parcial,
  }
}

function tabela(escritaLogado: Partial<Record<'insert' | 'update' | 'delete', boolean>> = {}): TabelaDoCatalogo {
  return {
    nome: 'settings',
    coluna: 'chave',
    escrita: {
      anon: { insert: false, update: false, delete: false },
      authenticated: { insert: false, update: false, delete: false, ...escritaLogado },
    },
    legivel: { anon: null, authenticated: 'chave' },
  }
}

const semListas: Listas = { pendentes: [], leituras: [], apagadas: [] }
const comPendente: Listas = {
  ...semListas,
  pendentes: [{ assinatura: 'f(p_id bigint)', quando: 'Dia 2 (cupom)' }],
}

describe('ehRecusaDePermissao', () => {
  test('aceita a recusa do Postgres por falta de privilégio (401 anônimo, 403 logado)', () => {
    expect(ehRecusaDePermissao(recusaAnon)).toBe(true)
    expect(ehRecusaDePermissao(recusaLogado)).toBe(true)
  })

  test.each<[string, RespostaDaApi]>([
    ['42501 levantado de dentro da função (ela rodou)', { status: 403, codigo: '42501', mensagem: 'sem papel' }],
    [
      'RLS barrando a linha (o privilégio existe)',
      { status: 403, codigo: '42501', mensagem: 'new row violates row-level security policy for table "x"' },
    ],
    ['função não encontrada no cache', { status: 404, codigo: 'PGRST202', mensagem: 'Could not find the function' }],
    ['erro de valor antes do privilégio', { status: 400, codigo: '428C9', mensagem: 'cannot insert a non-DEFAULT' }],
    ['sucesso sem linhas', { status: 204, codigo: null, mensagem: '' }],
    ['sucesso', { status: 200, codigo: null, mensagem: '' }],
    ['JWT inválido', { status: 401, codigo: 'PGRST301', mensagem: 'JWSError' }],
    ['sem resposta', { status: 0, codigo: null, mensagem: 'sem resposta da API' }],
    ['42501 com status estranho', { status: 500, codigo: '42501', mensagem: 'permission denied for function f' }],
  ])('não conta como recusa: %s', (_, resposta) => {
    expect(ehRecusaDePermissao(resposta)).toBe(false)
  })
})

describe('classificarFuncao', () => {
  test('sem EXECUTE e recusada pela API: recusado', () => {
    expect(classificarFuncao(funcao(), 'anon', recusaAnon, semListas).classe).toBe('recusado')
  })

  test.each<[string, RespostaDaApi]>([
    ['não encontrada', { status: 404, codigo: 'PGRST202', mensagem: 'Could not find the function' }],
    ['rodou', { status: 200, codigo: null, mensagem: '' }],
    ['sem resposta', { status: 0, codigo: null, mensagem: 'sem resposta da API' }],
  ])('sem EXECUTE, mas a API não recusou por permissão (%s): falha', (_, resposta) => {
    const c = classificarFuncao(funcao(), 'authenticated', resposta, semListas)
    expect(c.classe).toBe('falha')
    expect(c.evidencia).toContain('não recusou por permissão')
  })

  test('executável por authenticated e na lista de pendentes: pendente, com o dia da conversão', () => {
    const c = classificarFuncao(
      funcao({ executavel: { anon: false, authenticated: true, service_role: false } }),
      'authenticated',
      null,
      comPendente,
    )
    expect(c).toEqual({ classe: 'pendente', evidencia: 'executável (catálogo); pendente de conversão: Dia 2 (cupom)' })
  })

  test('executável por authenticated e fora das listas: falha', () => {
    const c = classificarFuncao(
      funcao({ executavel: { anon: false, authenticated: true, service_role: false } }),
      'authenticated',
      null,
      semListas,
    )
    expect(c.classe).toBe('falha')
    expect(c.evidencia).toContain('fora das listas')
  })

  test('executável por anon é falha mesmo na lista de pendentes', () => {
    const f = funcao({ executavel: { anon: true, authenticated: true, service_role: false } })
    expect(classificarFuncao(f, 'anon', null, comPendente).classe).toBe('falha')
  })

  test('a pendência vale para a assinatura exata: outra assinatura com o mesmo nome é falha', () => {
    const outra = funcao({
      assinatura: 'f(p_id bigint, p_extra text)',
      executavel: { anon: false, authenticated: true, service_role: false },
    })
    expect(classificarFuncao(outra, 'authenticated', null, comPendente).classe).toBe('falha')
  })

  test('leitura permitida precisa ser stable; volatile é falha', () => {
    const listas: Listas = { ...semListas, leituras: [{ assinatura: 'f(p_id bigint)', papeis: ['anon'] }] }
    const aberta = { anon: true, authenticated: false, service_role: false }
    expect(classificarFuncao(funcao({ executavel: aberta, volatil: false }), 'anon', null, listas).classe).toBe(
      'leitura',
    )
    const volatil = classificarFuncao(funcao({ executavel: aberta, volatil: true }), 'anon', null, listas)
    expect(volatil.classe).toBe('falha')
    expect(volatil.evidencia).toContain('volatile')
  })

  test('leitura permitida só para os papéis listados', () => {
    const listas: Listas = { ...semListas, leituras: [{ assinatura: 'f(p_id bigint)', papeis: ['authenticated'] }] }
    const f = funcao({ volatil: false, executavel: { anon: true, authenticated: true, service_role: false } })
    expect(classificarFuncao(f, 'authenticated', null, listas).classe).toBe('leitura')
    expect(classificarFuncao(f, 'anon', null, listas).classe).toBe('falha')
  })

  test('sem EXECUTE e com argumento sem nome (a API não chama): recusado pelo catálogo', () => {
    expect(classificarFuncao(funcao({ argumentos: null }), 'anon', null, semListas).classe).toBe('recusado')
  })
})

describe('classificarTabela', () => {
  test('sem privilégio e recusada pela API: recusado', () => {
    expect(classificarTabela(tabela(), 'authenticated', 'update', recusaLogado).classe).toBe('recusado')
  })

  test('com privilégio de escrita no catálogo: falha, mesmo que a API tenha recusado', () => {
    const c = classificarTabela(tabela({ delete: true }), 'authenticated', 'delete', recusaLogado)
    expect(c.classe).toBe('falha')
    expect(c.evidencia).toContain('DELETE')
  })

  test('sem privilégio, mas a API não recusou por permissão: falha', () => {
    const rls = { status: 403, codigo: '42501', mensagem: 'new row violates row-level security policy' }
    expect(classificarTabela(tabela(), 'authenticated', 'insert', rls).classe).toBe('falha')
    expect(classificarTabela(tabela(), 'anon', 'update', { status: 204, codigo: null, mensagem: '' }).classe).toBe(
      'falha',
    )
  })
})

describe('listas', () => {
  test('pendente convertido (sem EXECUTE para anon e authenticated) gera aviso para sair da lista', () => {
    const convertida = funcao()
    const avisos = avisosDasListas([convertida], comPendente)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toContain('f(p_id bigint): já não é executável pela API (convertida)')
  })

  test('pendente que não existe mais no banco gera aviso', () => {
    expect(avisosDasListas([], comPendente)).toEqual([
      'f(p_id bigint): não existe mais no banco; tire da lista de pendentes de conversão',
    ])
  })

  test('pendente ainda executável não gera aviso', () => {
    const aberta = funcao({ executavel: { anon: false, authenticated: true, service_role: false } })
    expect(avisosDasListas([aberta], comPendente)).toEqual([])
  })

  test('as assinaturas que as migrações da D34 apagaram ficam na lista de apagadas, e nenhuma é pendente', () => {
    const pendentes = PENDENTES_DE_CONVERSAO.map((p) => p.assinatura)
    expect(ASSINATURAS_APAGADAS.map((a) => [a.assinatura, a.quando])).toEqual([
      ['log_access(p_ip_enc text, p_rota text, p_user_agent_hash text, p_fuso text)', 'conta_v2 (Dia 1)'],
      ['mark_notifications_read()', 'conta_v2 (Dia 1)'],
      ['check_receipt_key(p_access_key text)', 'cupom_v2 (Dia 2)'],
      [
        'submit_receipt(p_access_key text, p_items jsonb, p_photo_ids bigint[], p_qr_url text, p_qr_versao integer)',
        'cupom_v2 (Dia 2)',
      ],
      [
        'register_receipt_photo(p_user_id uuid, p_path text, p_bytes integer, p_largura integer, p_altura integer, ' +
          'p_sha256 text, p_dhash bigint, p_qr_lido text, p_device_hash text, p_ip_hash text)',
        'cupom_v2 (Dia 2)',
      ],
      ['claim_next_receipt()', 'moderacao_v2 (Dia 3)'],
      ['claim_receipt(p_id bigint)', 'moderacao_v2 (Dia 3)'],
      ['release_receipt(p_id bigint)', 'moderacao_v2 (Dia 3)'],
      ['review_receipt(p_id bigint, p_decisao text, p_reason_id integer)', 'moderacao_v2 (Dia 3)'],
      ['set_setting(p_chave text, p_valor jsonb)', 'equipe_painel (Dia 3)'],
      [
        'redeem(p_reward_id bigint, p_idem uuid, p_entrega text, p_endereco_enc text, p_endereco_hash text)',
        'resgate_v2 (Dia 3)',
      ],
      ['advance_redemption(p_id bigint, p_rastreio text)', 'resgate_v2 (Dia 3)'],
      ['cancel_redemption(p_id bigint, p_motivo text)', 'resgate_v2 (Dia 3)'],
      ['restock(p_reward_id bigint, p_quantidade integer)', 'catalogo_v2 (Dia 3)'],
      ['set_product_points(p_sku text, p_pontos integer)', 'catalogo_v2 (Dia 3)'],
      ['lgpd_export(p_actor uuid, p_session_id uuid, p_protocolo text)', 'lgpd_gestao (12/11)'],
      [
        'confirm_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_endereco_enc text, p_endereco_hash text, ' +
          'p_salvar_no_perfil boolean, p_telefone_enc text, p_uf text)',
        'regulamento_vs3 (17/11)',
      ],
    ])
    for (const { assinatura } of ASSINATURAS_APAGADAS) expect(pendentes).not.toContain(assinatura)
  })

  test('a lista de pendentes de conversão está vazia: toda função da Fase 1 foi convertida para a D34 (P-032)', () => {
    expect(PENDENTES_DE_CONVERSAO).toEqual([])
  })

  test('a única leitura direta permitida é regras_publicas(), para anon e authenticated (S-05)', () => {
    expect(LEITURAS_PERMITIDAS).toEqual([{ assinatura: 'regras_publicas()', papeis: ['anon', 'authenticated'] }])
  })

  test('assinatura apagada que volta ao banco é falha, mesmo sem EXECUTE para a API (S01-A3: DROP, não revoke)', () => {
    const listas: Listas = { ...semListas, apagadas: [{ assinatura: 'f(p_id bigint)', quando: 'conta_v2 (Dia 1)' }] }
    const fechada = classificarFuncao(funcao(), 'anon', recusaAnon, listas)
    expect(fechada.classe).toBe('falha')
    expect(fechada.evidencia).toContain('apagada na conta_v2 (Dia 1) e voltou ao banco')
    const aberta = funcao({ executavel: { anon: false, authenticated: true, service_role: false } })
    expect(classificarFuncao(aberta, 'authenticated', null, listas).classe).toBe('falha')
  })

  test('assinatura apagada ausente do banco não gera aviso: é o estado esperado', () => {
    const listas: Listas = { ...semListas, apagadas: [{ assinatura: 'g()', quando: 'conta_v2 (Dia 1)' }] }
    expect(avisosDasListas([funcao()], listas)).toEqual([])
  })

  test('a lista de pendentes só encolhe: nada fora das funções da Fase 1 do início do Dia 1', () => {
    const doDia1 = [
      'log_access(p_ip_enc text, p_rota text, p_user_agent_hash text, p_fuso text)',
      'mark_notifications_read()',
      'check_receipt_key(p_access_key text)',
      'submit_receipt(p_access_key text, p_items jsonb, p_photo_ids bigint[], p_qr_url text, p_qr_versao integer)',
      'claim_next_receipt()',
      'claim_receipt(p_id bigint)',
      'release_receipt(p_id bigint)',
      'review_receipt(p_id bigint, p_decisao text, p_reason_id integer)',
      'redeem(p_reward_id bigint, p_idem uuid, p_entrega text, p_endereco_enc text, p_endereco_hash text)',
      'advance_redemption(p_id bigint, p_rastreio text)',
      'cancel_redemption(p_id bigint, p_motivo text)',
      'restock(p_reward_id bigint, p_quantidade integer)',
      'set_setting(p_chave text, p_valor jsonb)',
      'set_product_points(p_sku text, p_pontos integer)',
    ]
    const assinaturas = PENDENTES_DE_CONVERSAO.map((p) => p.assinatura)
    for (const assinatura of assinaturas) expect(doDia1).toContain(assinatura)
    expect(new Set(assinaturas).size).toBe(assinaturas.length)
  })
})

describe('argumentosDeEntrada', () => {
  test('sem modos, todos os argumentos são de entrada', () => {
    expect(argumentosDeEntrada(['p_a', 'p_b'], null, 2)).toEqual(['p_a', 'p_b'])
  })

  test('ignora argumentos de saída (OUT e TABLE)', () => {
    expect(argumentosDeEntrada(['p_a', 'saida', 'p_b', 'coluna'], ['i', 'o', 'b', 't'], 2)).toEqual(['p_a', 'p_b'])
  })

  test('função sem argumentos', () => {
    expect(argumentosDeEntrada(null, null, 0)).toEqual([])
  })

  test('argumento de entrada sem nome: nulo (a API só chama por nome)', () => {
    expect(argumentosDeEntrada(null, null, 1)).toBeNull()
    expect(argumentosDeEntrada(['p_a', ''], null, 2)).toBeNull()
  })
})

describe('resumo e saída', () => {
  const linhas: LinhaDaMatriz[] = [
    {
      tipo: 'funcao',
      alvo: 'f(p_id bigint)',
      classe: 'pendente',
      resultados: [
        { identidade: 'anônimo', operacao: 'executar', classe: 'recusado', evidencia: 'x', http: 401, codigo: '42501' },
        {
          identidade: 'participante-1',
          operacao: 'executar',
          classe: 'pendente',
          evidencia: 'p',
          http: null,
          codigo: null,
        },
      ],
    },
    {
      tipo: 'tabela',
      alvo: 'settings',
      classe: 'falha',
      resultados: [
        { identidade: 'anônimo', operacao: 'insert', classe: 'recusado', evidencia: 'x', http: 401, codigo: '42501' },
        {
          identidade: 'participante-1',
          operacao: 'update',
          classe: 'falha',
          evidencia: 'abriu',
          http: 204,
          codigo: null,
        },
      ],
    },
  ]

  test('a classe da linha é a pior das tentativas', () => {
    expect(classeDaLinha(['recusado', 'pendente', 'recusado'])).toBe('pendente')
    expect(classeDaLinha(['pendente', 'falha', 'leitura'])).toBe('falha')
    expect(classeDaLinha([])).toBe('recusado')
  })

  test('conta tentativas por classe e funções pendentes', () => {
    expect(resumir(linhas, 1)).toEqual({
      recusadas: 2,
      pendentes: 1,
      leituras: 0,
      falhas: 1,
      funcoes_pendentes: 1,
      avisos: 1,
    })
  })

  test('a saída legível mostra falhas uma a uma, avisos e resumo, sem segredo nem CPF', () => {
    const resultado: ResultadoDaMatriz = {
      ok: false,
      alvo: { modo: 'local', projeto: null },
      identidades: [
        { rotulo: 'anônimo', papel: 'anon' },
        { rotulo: 'participante-1', papel: 'authenticated' },
      ],
      controles: [{ identidade: 'anônimo', ok: true, evidencia: 'lê products (HTTP 200)' }],
      funcoes: linhas.slice(0, 1),
      tabelas: linhas.slice(1),
      avisos: ['g(): não existe mais no banco; tire da lista de pendentes de conversão'],
      resumo: resumir(linhas, 1),
      limpeza: { criadas: 1, apagadas: 1, falhas: [] },
    }
    const saida = formatarMatriz(resultado)
    expect(saida).toContain('Matriz de chamada direta · pilha local')
    expect(saida).toContain('  … pendente  f(p_id bigint)')
    expect(saida).toContain('      anônimo: HTTP 401 42501 · participante-1: p')
    expect(saida).toContain('  ✗ FALHA     settings')
    expect(saida).toContain('      ✗ participante-1 update: abriu')
    expect(saida).toContain('  ! g(): não existe mais no banco')
    expect(saida).toContain('Resumo: 2 tentativas recusadas, 1 pendentes de conversão (1 funções), 1 falhas, 1 avisos.')
    expect(saida.split('\n').at(-1)).toBe('A matriz NÃO passou: corrija as falhas acima.')
    expect(contemCpf(saida)).toBe(false)
    expect(saida).not.toMatch(/eyJ|sb_secret|sb_publishable/)
  })
})
