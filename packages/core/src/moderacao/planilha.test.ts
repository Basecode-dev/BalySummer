import { describe, expect, test } from 'vitest'
import { falha } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import type { Servico } from '../nucleo/servico.ts'
import {
  argsDe,
  assinadorDublado,
  CAMINHO,
  CHAVE,
  contexto,
  CPF_CIFRADO,
  CPF_DO_PARTICIPANTE,
  cripto,
  DONO,
  dublesDaModeracao,
  excecaoSql,
  FOTO,
  okSql,
  recusaSql,
  TOKEN,
  URL_ASSINADA,
} from './dubles.fixture.ts'
import type { RespostaDublada } from './dubles.fixture.ts'
import {
  criarServicosDaModeracao,
  FUNCOES_SQL_DA_PLANILHA as P,
  LIMITES_DA_PLANILHA,
  TEXTOS_DOS_MOTIVOS_INTERNOS,
  VALIDADE_DA_URL_DA_FOTO_S,
} from './index.ts'
import type { UrlDeLeitura } from './index.ts'

/**
 * S-24: a planilha de participantes (auditor, auditor administrador e gestão) e a reavaliação (só a gestão). O banco
 * (`planilha_de_participantes`) confere papel, sessão, conflito de interesse e devolve o `cpf_enc` e o caminho da foto
 * só ao serviço; aqui o alvo é o serviço: o que entra, o que sai e o que nunca sai.
 */

type Dubles = ReturnType<typeof dublesDaModeracao>

const { assinador } = assinadorDublado()
const planilha = criarServicosDaModeracao({ fotos: assinador }).participantes

/** Para as tabelas de casos: qualquer serviço da planilha, com a saída e os códigos alargados. */
const qualquer = <S, C extends CodigoErro>(servico: Servico<S, C>): Servico<unknown, CodigoErro> => servico

async function rodar<S, C extends CodigoErro>(
  servico: Servico<S, C>,
  entrada: unknown,
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: Parameters<typeof dublesDaModeracao>[1] = {},
  ajustar: (d: Dubles) => void = () => undefined,
) {
  const dubles = dublesDaModeracao(respostas, opcoes)
  ajustar(dubles)
  const r = await servico(dubles.deps, { entrada, token: TOKEN, ctx: contexto() })
  return { r, ...dubles }
}

const OUTRO = 'bbbbbbbb-0000-4000-8000-000000000007'
const CPF_DO_OUTRO = '11144477735'
const CIFRA_DO_OUTRO = cripto.cifrar(CPF_DO_OUTRO, `profiles.cpf_enc:${OUTRO}`)

/** O que nunca sai de um serviço da planilha, mesmo que o banco mande por engano. */
const PROIBIDAS = [
  'cpf_enc',
  'telefone_enc',
  'endereco_enc',
  'email',
  'path',
  'caminho',
  'foto_caminho',
  'ip_hash',
  'device_hash',
  'qr_url',
  'cpf_hash',
]

function chaves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(chaves)
  if (typeof valor !== 'object' || valor === null) return []
  return Object.entries(valor).flatMap(([chave, filho]) => [chave, ...chaves(filho)])
}

function semNadaProibido(valor: unknown): void {
  const texto = JSON.stringify(valor)
  for (const chave of chaves(valor)) expect(PROIBIDAS).not.toContain(chave)
  for (const cpf of [CPF_DO_PARTICIPANTE, '529.982.247-25', CPF_DO_OUTRO, '111.444.777-35']) {
    expect(texto).not.toContain(cpf)
  }
  expect(texto).not.toContain(CAMINHO)
  expect(texto).not.toContain('v1:')
}

/** Uma linha da `participants_list`, com lixo que nunca pode sair. */
function pessoa(id: string, nome: string, cifra: string | null, extra: Record<string, unknown> = {}) {
  return {
    id,
    nome,
    cpf_enc: cifra,
    uf: 'SP',
    situacao: 'ativo',
    cadastro_em: '2026-10-20T12:00:00.123456+00:00',
    cupons: 2,
    email: 'carlos@teste.local',
    telefone_enc: 'v1:x:y:z',
    ...extra,
  }
}

const LISTA = okSql({
  ok: true,
  itens: [
    pessoa(DONO, 'Carlos Alberto Mendes', CPF_CIFRADO),
    pessoa(OUTRO, 'Érica Ávila', CIFRA_DO_OUTRO, { uf: null, situacao: 'sinalizado', cupons: 0 }),
  ],
  proximo: { chave: 'erica avila', id: OUTRO },
})

// ── Pipeline: papel, limite por pessoa da equipe, registro de acesso, ator e sessão (D34) ────────────────────────────

describe('pipeline da planilha (S-24: auditor ou gestão; S-25: também a logística; reavaliar só a gestão)', () => {
  type Nome = 'listar' | 'ver' | 'cupom' | 'foto' | 'reavaliar' | 'corrigir' | 'prepararCelulares'
  /** S-27: só as leituras têm limite por hora; as decisões e a preparação, não. */
  const comLimite = (nome: Nome): nome is keyof typeof LIMITES_DA_PLANILHA => Object.hasOwn(LIMITES_DA_PLANILHA, nome)
  const CASOS: [Nome, Servico<unknown, CodigoErro>, unknown, string, string][] = [
    // S-25: a logística também consulta (é o SAC); reavaliar continua só da gestão.
    ['listar', qualquer(planilha.listar), {}, 'auditor,logistica,gestao', P.listar],
    ['ver', qualquer(planilha.ver), { id: DONO }, 'auditor,logistica,gestao', P.ver],
    ['cupom', qualquer(planilha.cupom), { protocolo: 'C-123' }, 'auditor,logistica,gestao', P.cupom],
    ['foto', qualquer(planilha.foto), { protocolo: 'C-123', foto_id: FOTO }, 'auditor,logistica,gestao', P.foto],
    [
      'reavaliar',
      qualquer(planilha.reavaliar),
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere com os itens' },
      'gestao',
      P.reavaliar,
    ],
    // S-26: corrigir os pontos do cupom aprovado, só a gestão.
    [
      'corrigir',
      qualquer(planilha.corrigir),
      {
        protocolo: 'C-123',
        itens: [{ sku: 'coco_acai_250', qtd: 30 }],
        justificativa: 'a foto mostra latas de 250 ml',
      },
      'gestao',
      P.corrigir,
    ],
    // S-27: a preparação da busca por celular, só a gestão.
    ['prepararCelulares', qualquer(planilha.prepararCelulares), {}, 'gestao', P.celularesPendentes],
  ]

  test.each(CASOS)(
    '%s: sessão → papel → limite (só nas leituras) → registro de acesso → função, com p_actor',
    async (nome, servico, entrada, papeis, funcao) => {
      const { ordem, rpc, auditor, sessao, deps } = await rodar(servico, entrada, {
        [funcao]: excecaoSql('forbidden', '42501'),
      })
      expect(ordem).toEqual([
        'sessao',
        `papel:${papeis}`,
        ...(comLimite(nome) ? ['limite'] : []),
        `acesso:participantes.${nome}`,
        `sql:${funcao}`,
      ])
      if (comLimite(nome)) {
        expect(deps.consumirLimite).toHaveBeenCalledWith([
          { uso: `planilha_${nome}`, valor: auditor, maximo: LIMITES_DA_PLANILHA[nome], janela_s: 3600 },
        ])
      } else {
        // S-27 (a pedido da Baly): as decisões da gestão não têm limite por hora, como a moderação.
        expect(deps.consumirLimite).not.toHaveBeenCalled()
      }
      const args = argsDe(rpc, funcao)
      expect(args).toMatchObject({ p_actor: auditor, p_session_id: sessao })
      // Só a pessoa da planilha vai como p_user_id (o alvo); quem consulta é sempre o p_actor.
      expect(Object.hasOwn(args, 'p_user_id')).toBe(nome === 'ver')
    },
  )

  test('os limites por pessoa da equipe, por hora, só nas leituras (S-27: as decisões ficaram sem limite)', () => {
    expect(LIMITES_DA_PLANILHA).toEqual({ listar: 120, ver: 120, cupom: 300, foto: 600 })
  })

  test.each(CASOS)(
    '%s: papel recusado no banco (a leitura; no reavaliar, também auditor e logística) → sem_permissao, sem limite nem função',
    async (_n, servico, entrada, papeis) => {
      const { r, ordem } = await rodar(servico, entrada, {}, { papel: falha('sem_permissao') })
      expect(r).toEqual({ ok: false, erro: 'sem_permissao' })
      expect(ordem).toEqual(['sessao', `papel:${papeis}`])
    },
  )

  test.each(CASOS)('%s: sessão aal1 → mfa_obrigatorio', async (_n, servico, entrada) => {
    const { r, ordem } = await rodar(servico, entrada, {}, { aal: 'aal1' })
    expect(r).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(ordem).toEqual(['sessao'])
  })

  test.each(CASOS.filter(([nome]) => comLimite(nome)))(
    '%s: limite estourado → limite_excedido com a espera, sem registrar nem chamar a função',
    async (_n, servico, entrada) => {
      const { r, ordem } = await rodar(servico, entrada, {}, {}, (d) => {
        d.deps.consumirLimite.mockResolvedValueOnce(falha('limite_excedido', { aguarde_s: 600 }))
      })
      expect(r).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 600 })
      expect(ordem.some((e) => e.startsWith('acesso:') || e.startsWith('sql:'))).toBe(false)
    },
  )

  test.each(CASOS)(
    '%s: registro de acesso falhou (Marco Civil) → tente_novamente, sem a função',
    async (_n, servico, entrada) => {
      const { r, ordem } = await rodar(servico, entrada, {}, { acesso: false })
      expect(r).toEqual({ ok: false, erro: 'tente_novamente' })
      expect(ordem.some((e) => e.startsWith('sql:'))).toBe(false)
    },
  )

  test.each(CASOS)(
    '%s: antes do `aplicar` (função ausente) → servico_pausado, registrado',
    async (_n, servico, entrada, _p, funcao) => {
      const { r, deps } = await rodar(servico, entrada, {
        [funcao]: excecaoSql('Could not find the function', 'PGRST202'),
      })
      expect(r).toEqual({ ok: false, erro: 'servico_pausado' })
      expect(deps.falhou).toHaveBeenCalled()
    },
  )

  test.each([
    ['listar', qualquer(planilha.listar), { p_actor: DONO }],
    ['ver', qualquer(planilha.ver), { id: DONO, user_id: OUTRO }],
    ['cupom', qualquer(planilha.cupom), { protocolo: 'C-123', status: 'aprovado' }],
    ['foto com caminho', qualquer(planilha.foto), { protocolo: 'C-123', foto_id: FOTO, path: CAMINHO }],
    ['foto com URL', qualquer(planilha.foto), { protocolo: 'C-123', foto_id: FOTO, url: URL_ASSINADA }],
    [
      'reavaliar com pontos',
      qualquer(planilha.reavaliar),
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere com os itens', pontos: 200 },
    ],
    [
      'corrigir com pontos',
      qualquer(planilha.corrigir),
      {
        protocolo: 'C-123',
        itens: [{ sku: 'coco_acai_250', qtd: 30, pontos_unit: 9 }],
        justificativa: 'a foto mostra',
      },
    ],
    [
      'corrigir com o lançamento',
      qualquer(planilha.corrigir),
      { protocolo: 'C-123', itens: [], justificativa: 'a foto mostra outra nota', lancamento: 200 },
    ],
  ] as [string, Servico<unknown, CodigoErro>, unknown][])(
    '%s: do cliente nunca vêm ator, pontos, status, URL nem caminho (campo a mais → entrada_invalida)',
    async (_n, servico, entrada) => {
      const { r, rpc } = await rodar(servico, entrada)
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    },
  )
})

// ── participantes listar ─────────────────────────────────────────────────────────────────────────────────────────

describe('participantes listar (50 por vez, em ordem alfabética, busca pelo nome)', () => {
  test('sem busca: nome, CPF mascarado, UF, situação, cadastro e cupons; nunca a cifra, o e-mail nem o CPF inteiro', async () => {
    const { r, rpc } = await rodar(planilha.listar, {}, { [P.listar]: LISTA })
    expect(argsDe(rpc, P.listar)).toMatchObject({
      p_busca: null,
      p_cursor_chave: null,
      p_cursor_id: null,
      p_limite: 50,
    })
    expect(r.ok && r.dados.itens).toEqual([
      {
        id: DONO,
        nome: 'Carlos Alberto Mendes',
        cpf: '***.982.247-**',
        uf: 'SP',
        situacao: 'ativo',
        cadastro_em: '2026-10-20T12:00:00.123Z',
        cupons: 2,
      },
      {
        id: OUTRO,
        nome: 'Érica Ávila',
        cpf: '***.444.777-**',
        uf: null,
        situacao: 'sinalizado',
        cadastro_em: '2026-10-20T12:00:00.123Z',
        cupons: 0,
      },
    ])
    semNadaProibido(r)
  })

  test('a busca vai aparada; de 3 a 60 caracteres depois de aparar (fora disso, entrada_invalida sem chamar o banco)', async () => {
    const { rpc } = await rodar(planilha.listar, { busca: '  ávila ' }, { [P.listar]: LISTA })
    expect(argsDe(rpc, P.listar)).toMatchObject({ p_busca: 'ávila' })
    for (const busca of ['', '  ', 'ab', ' ab ', 'x'.repeat(61), 7]) {
      const recusada = await rodar(planilha.listar, { busca }, { [P.listar]: LISTA })
      expect(recusada.r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { busca: 'entrada_invalida' } })
      expect(recusada.rpc).not.toHaveBeenCalled()
    }
    const no60 = await rodar(planilha.listar, { busca: 'x'.repeat(60) }, { [P.listar]: LISTA })
    expect(no60.r.ok).toBe(true)
  })

  test('cursor opaco: devolve o par (chave, id) do banco exatamente como veio, sem passar pela URL', async () => {
    const primeira = await rodar(planilha.listar, {}, { [P.listar]: LISTA })
    const cursor = primeira.r.ok ? primeira.r.dados.proximo_cursor : null
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(cursor).not.toContain('erica')
    const segunda = await rodar(
      planilha.listar,
      { busca: 'avila', cursor },
      { [P.listar]: okSql({ ok: true, itens: [], proximo: null }) },
    )
    expect(argsDe(segunda.rpc, P.listar)).toMatchObject({
      p_busca: 'avila',
      p_cursor_chave: 'erica avila',
      p_cursor_id: OUTRO,
    })
    expect(segunda.r).toEqual({ ok: true, dados: { itens: [], proximo_cursor: null } })
  })

  test('cursor adulterado, de outra lista ou grande demais → entrada_invalida no cursor, sem chamar o banco', async () => {
    const daPessoa = await rodar(planilha.ver, { id: DONO }, { [P.ver]: PESSOA })
    const cursorDaPessoa = daPessoa.r.ok ? daPessoa.r.dados.cupons.proximo_cursor : null
    for (const cursor of [
      'nao-e-um-cursor!',
      Buffer.from('l["x"]').toString('base64url'),
      Buffer.from('l["x","nao-uuid"]').toString('base64url'),
      cursorDaPessoa,
      'A'.repeat(801),
    ]) {
      const { r, rpc } = await rodar(planilha.listar, { cursor }, { [P.listar]: LISTA })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  test('CPF que não abre (AAD de outra linha) → oculto, registrado; a lista continua', async () => {
    const { r, deps } = await rodar(
      planilha.listar,
      {},
      {
        [P.listar]: okSql({ ok: true, itens: [pessoa(DONO, 'Carlos Mendes', CIFRA_DO_OUTRO)], proximo: null }),
      },
    )
    expect(r.ok && r.dados.itens[0]?.cpf).toBe('***.***.***-**')
    expect(deps.falhou).toHaveBeenCalledWith(expect.objectContaining({ detalhe: 'cpf_enc_nao_abre' }))
  })

  test('resposta fora da forma → erro_interno (nada cru sai)', async () => {
    const { r } = await rodar(planilha.listar, {}, { [P.listar]: okSql({ ok: true, itens: [{ id: 'x' }] }) })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('termo curto ou cursor pela metade recusados pelo banco (invalid_input) → entrada_invalida', async () => {
    const { r } = await rodar(planilha.listar, { busca: 'abc' }, { [P.listar]: excecaoSql('invalid_input', '22023') })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida' })
  })
})

// ── participantes ver ────────────────────────────────────────────────────────────────────────────────────────────

const PESSOA = okSql({
  ok: true,
  participante: pessoa(DONO, 'Carlos Alberto Mendes', CPF_CIFRADO, { cupons: 3 }),
  cupons: [
    {
      id: 125,
      protocolo: 'C-125',
      status: 'reprovado',
      enviado_em: '2026-10-26T10:00:00.654321+00:00',
      decidido_em: '2026-10-26T11:00:00+00:00',
      pontos_declarados: 9,
      pontos_aprovados: null,
      motivo_interno: { codigo: 'foto', texto: 'texto do banco' },
      reavaliado: false,
      path: CAMINHO,
    },
    {
      id: 124,
      protocolo: 'C-124',
      status: 'aprovado',
      enviado_em: '2026-10-25T10:00:00+00:00',
      decidido_em: null,
      pontos_declarados: 6,
      pontos_aprovados: 6,
      motivo_interno: null,
      reavaliado: true,
    },
  ],
  proximo: { em: '2026-10-25T10:00:00.123456+00:00', id: 124 },
})

describe('participantes ver (a pessoa e os cupons dela, do mais novo)', () => {
  test('o alvo vai como p_user_id e quem consulta como p_actor; CPF mascarado; motivo interno com o texto da equipe', async () => {
    const { r, rpc, auditor } = await rodar(planilha.ver, { id: DONO.toUpperCase() }, { [P.ver]: PESSOA })
    expect(argsDe(rpc, P.ver)).toMatchObject({
      p_actor: auditor,
      p_user_id: DONO,
      p_cursor_em: null,
      p_cursor_id: null,
      p_limite: 50,
    })
    expect(r.ok && r.dados.participante).toEqual({
      id: DONO,
      nome: 'Carlos Alberto Mendes',
      cpf: '***.982.247-**',
      uf: 'SP',
      situacao: 'ativo',
      cadastro_em: '2026-10-20T12:00:00.123Z',
      cupons: 3,
    })
    expect(r.ok && r.dados.cupons.itens).toEqual([
      {
        id: 125,
        protocolo: 'C-125',
        status: 'reprovado',
        enviado_em: '2026-10-26T10:00:00.654Z',
        decidido_em: '2026-10-26T11:00:00.000Z',
        pontos_declarados: 9,
        pontos_aprovados: null,
        motivo_interno: { codigo: 'foto', texto: TEXTOS_DOS_MOTIVOS_INTERNOS.foto },
        reavaliado: false,
      },
      {
        id: 124,
        protocolo: 'C-124',
        status: 'aprovado',
        enviado_em: '2026-10-25T10:00:00.000Z',
        decidido_em: null,
        pontos_declarados: 6,
        pontos_aprovados: 6,
        motivo_interno: null,
        reavaliado: true,
      },
    ])
    semNadaProibido(r)
  })

  test('o cursor leva o instante do banco com os microssegundos (o "Carregar mais" não pula cupom)', async () => {
    const primeira = await rodar(planilha.ver, { id: DONO }, { [P.ver]: PESSOA })
    const cursor = primeira.r.ok ? primeira.r.dados.cupons.proximo_cursor : null
    expect(cursor).not.toBeNull()
    const segunda = await rodar(planilha.ver, { id: DONO, cursor }, { [P.ver]: PESSOA })
    expect(argsDe(segunda.rpc, P.ver)).toMatchObject({
      p_cursor_em: '2026-10-25T10:00:00.123456+00:00',
      p_cursor_id: 124,
    })
  })

  test('cursor da lista de participantes, adulterado ou id que não é uuid → entrada_invalida sem chamar o banco', async () => {
    const daLista = await rodar(planilha.listar, {}, { [P.listar]: LISTA })
    const cursorDaLista = daLista.r.ok ? daLista.r.dados.proximo_cursor : null
    for (const entrada of [
      { id: DONO, cursor: cursorDaLista },
      { id: DONO, cursor: Buffer.from('p["ontem",1]').toString('base64url') },
      { id: DONO, cursor: Buffer.from('p["2026-10-25T10:00:00Z",0]').toString('base64url') },
      { id: 'C-123' },
      { id: '' },
    ]) {
      const { r, rpc } = await rodar(planilha.ver, entrada, { [P.ver]: PESSOA })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  test('inexistente ou anonimizado → participante_nao_encontrado; resposta de outra pessoa → erro_interno', async () => {
    const nao = await rodar(planilha.ver, { id: DONO }, { [P.ver]: excecaoSql('participant_not_found', 'P0002') })
    expect(nao.r).toEqual({ ok: false, erro: 'participante_nao_encontrado' })
    const outra = await rodar(planilha.ver, { id: OUTRO }, { [P.ver]: PESSOA })
    expect(outra.r).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test('conta ligada a quem consulta (o banco devolve conflict_of_interest e alerta a gestão) → conflito_interesse', async () => {
    const { r } = await rodar(planilha.ver, { id: DONO }, { [P.ver]: recusaSql('conflict_of_interest') })
    expect(r).toEqual({ ok: false, erro: 'conflito_interesse' })
  })
})

// ── participantes cupom ──────────────────────────────────────────────────────────────────────────────────────────

const AUDITORA = { nome: '[teste] Auditor do roteiro', papel: 'auditor' }
const GESTORA = { nome: 'Gestora G.', papel: 'gestao' }

/** O que a `receipt_for_staff` devolve para um cupom recusado, com lixo que nunca pode sair. */
function cupomDaEquipe(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    id: 123,
    protocolo: 'C-123',
    status: 'reprovado',
    enviado_em: '2026-10-25T13:00:00.123456+00:00',
    emissao: '10/2026',
    chave: CHAVE,
    modelo: 'nfce',
    reenvio_de: null,
    reenviado_como: null,
    participante: {
      id: DONO,
      nome: 'Carlos Alberto Mendes',
      cpf_enc: CPF_CIFRADO,
      uf: 'SP',
      situacao: 'ativo',
      conta_dias: 12,
      email_confirmado_dias: 12,
      cupons_aprovados: 3,
      anonimizado: false,
      email: 'carlos@teste.local',
    },
    loja: { cnpj: CHAVE.slice(6, 20), uf: 'SP', nome: 'MERCADO FULANO 529.982.247-25', cidade: 'São Paulo' },
    risco: 40,
    sinais: [{ codigo: 'conta_nova', peso: 10, params: {} }],
    pontos_declarados: 9,
    pontos_aprovados: null,
    pontos_creditados: null,
    corrigido: false,
    itens: [
      {
        sku: 'trad_473',
        nome: 'Baly Tradicional',
        embalagem: '473 ml',
        qtd: 3,
        qtd_aprovada: null,
        pontos_unit: 3,
        pontos: 9,
        acima_limite: false,
      },
    ],
    teto: null,
    fotos: [{ foto_id: FOTO, ordem: 1, path: CAMINHO }],
    pagina: {
      obrigatoria: false,
      motivos: [],
      url: 'https://www.nfce.fazenda.sp.gov.br/consulta',
      resultado: null,
      exigida_na_reavaliacao: false,
    },
    reservado_ate: null,
    correcao: null,
    devolucao: null,
    decidido_por: AUDITORA,
    decidido_em: '2026-10-25T14:00:00+00:00',
    motivo_recusa: 'O cupom não foi aprovado na análise.',
    motivo_interno: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
    reavaliacao: null,
    historico: [
      { em: '2026-10-25T13:00:00+00:00', acao: 'cupom_recebido', autor: 'participante', dados: { pontos: 9 } },
      {
        em: '2026-10-25T14:00:00+00:00',
        acao: 'cupom_reprovado',
        autor: AUDITORA,
        dados: { motivo: 9, risco: 40, sinaliza_conta: false, lista: [1, 2], objeto: { a: 1 } },
      },
      { em: '2026-10-25T14:00:00+00:00', acao: 'cupom_motivo_interno', autor: AUDITORA, dados: { motivo: 'foto' } },
      { em: '2026-10-25T14:00:01+00:00', acao: 'acao_nova_do_banco', autor: 'sistema', dados: {} },
    ],
    pode_reavaliar: true,
    pode_devolver: true,
    ip_hash: 'a'.repeat(64),
    device_hash: 'b'.repeat(64),
    qr_url: 'https://qr.exemplo.test/?p=1',
    ...extra,
  }
}

describe('participantes cupom (qualquer situação, sem reserva; cada abertura auditada no banco)', () => {
  test('o recusado: motivo genérico e interno, quem decidiu, histórico com rótulos; sem caminho, cifra nem CPF', async () => {
    const { r, rpc, auditor, sessao } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(cupomDaEquipe()),
      },
    )
    expect(argsDe(rpc, P.cupom)).toEqual({ p_actor: auditor, p_session_id: sessao, p_id: 123 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const d = r.dados
    expect(d).toMatchObject({
      id: 123,
      protocolo: 'C-123',
      status: 'reprovado',
      status_texto: 'Reprovado',
      enviado_em: '2026-10-25T13:00:00.123Z',
      emissao: '10/2026',
      chave: CHAVE,
      modelo: 'nfce',
      reenvio_de: null,
      reenviado_como: null,
      motivo_recusa: 'O cupom não foi aprovado na análise.',
      motivo_interno: { codigo: 'foto', texto: TEXTOS_DOS_MOTIVOS_INTERNOS.foto },
      decidido_por: { nome: '[teste] Auditor do roteiro', papel: 'auditor', papel_texto: 'Auditor' },
      decidido_em: '2026-10-25T14:00:00.000Z',
      reavaliacao: null,
      pode_reavaliar: true,
      pode_devolver: true,
      fotos: [{ foto_id: FOTO, ordem: 1 }],
      pagina: {
        obrigatoria: false,
        url: 'https://www.nfce.fazenda.sp.gov.br/consulta',
        resultado: null,
        exigida_na_reavaliacao: false,
      },
      reservado_ate: null,
    })
    expect(d.participante).toEqual({
      id: DONO,
      nome: 'Carlos Alberto Mendes',
      cpf: '***.982.247-**',
      uf: 'SP',
      situacao: 'ativo',
      situacao_texto: 'Ativa',
      conta_dias: 12,
      email_confirmado_dias: 12,
      cupons_aprovados: 3,
      anonimizado: false,
    })
    // A razão social de MEI traz o CPF do dono: a loja nunca sai com ele.
    expect(d.loja.nome).toBe('MERCADO FULANO')
    expect(d.sinais).toEqual([
      { codigo: 'conta_nova', gravidade: 'info', params: {}, texto: 'Conta criada há menos de 3 dias.' },
    ])
    expect(d.historico).toEqual([
      {
        em: '2026-10-25T13:00:00.000Z',
        acao: 'cupom_recebido',
        rotulo: 'Cupom recebido',
        autor: { tipo: 'participante', nome: null, papel: null, texto: 'Participante' },
        dados: { pontos: 9 },
      },
      {
        em: '2026-10-25T14:00:00.000Z',
        acao: 'cupom_reprovado',
        rotulo: 'Cupom recusado',
        autor: {
          tipo: 'equipe',
          nome: '[teste] Auditor do roteiro',
          papel: 'auditor',
          texto: '[teste] Auditor do roteiro (Auditor)',
        },
        // Só valores simples: listas e objetos ficam de fora.
        dados: { motivo: 9, risco: 40, sinaliza_conta: false },
      },
      {
        em: '2026-10-25T14:00:00.000Z',
        acao: 'cupom_motivo_interno',
        rotulo: 'Motivo interno da recusa',
        autor: {
          tipo: 'equipe',
          nome: '[teste] Auditor do roteiro',
          papel: 'auditor',
          texto: '[teste] Auditor do roteiro (Auditor)',
        },
        dados: { motivo: 'foto' },
      },
      {
        em: '2026-10-25T14:00:01.000Z',
        acao: 'acao_nova_do_banco',
        rotulo: 'Acao nova do banco',
        autor: { tipo: 'sistema', nome: null, papel: null, texto: 'Sistema' },
        dados: {},
      },
    ])
    semNadaProibido(r)
  })

  test('o reavaliado: aprovado, sem motivo interno, com a reavaliação (decisão, justificativa, quem e a recusa desfeita)', async () => {
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(
          cupomDaEquipe({
            status: 'aprovado',
            pontos_aprovados: 9,
            pontos_creditados: 9,
            decidido_por: GESTORA,
            motivo_recusa: null,
            motivo_interno: null,
            pagina: {
              obrigatoria: true,
              motivos: ['risco_alto'],
              url: null,
              resultado: 'confere',
              exigida_na_reavaliacao: true,
            },
            pode_reavaliar: false,
            pode_devolver: false,
            reavaliacao: {
              decisao: 'aprovar',
              justificativa: 'a foto confere com os itens',
              por: GESTORA,
              em: '2026-10-26T09:00:00+00:00',
              recusado_por: AUDITORA,
              recusado_em: '2026-10-25T14:00:00+00:00',
              motivo_interno_antes: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
            },
          }),
        ),
      },
    )
    expect(r.ok && r.dados).toMatchObject({
      status: 'aprovado',
      status_texto: 'Aprovado',
      pontos_aprovados: 9,
      pontos_creditados: 9,
      motivo_interno: null,
      pode_reavaliar: false,
      pode_devolver: false,
      pagina: {
        obrigatoria: true,
        url: null,
        resultado: 'confere',
        resultado_texto: 'Confere',
        exigida_na_reavaliacao: true,
      },
      reavaliacao: {
        decisao: 'aprovar',
        decisao_texto: 'Aprovado na reavaliação',
        justificativa: 'a foto confere com os itens',
        por: { nome: 'Gestora G.', papel: 'gestao', papel_texto: 'Gestão' },
        em: '2026-10-26T09:00:00.000Z',
        recusado_por: { nome: '[teste] Auditor do roteiro', papel: 'auditor', papel_texto: 'Auditor' },
        recusado_em: '2026-10-25T14:00:00.000Z',
        motivo_interno_antes: { codigo: 'foto', texto: TEXTOS_DOS_MOTIVOS_INTERNOS.foto },
      },
    })
  })

  test('o banco calcula o que a tela oferece (reavaliar, devolver, página exigida) e o núcleo só repassa', async () => {
    // Recusado, sem reenvio: o banco diz não (conta sinalizada, chave presa por outro cupom, já devolvido…).
    for (const [extra, reavaliar, devolver, exigida] of [
      [{}, true, true, false],
      [{ pode_reavaliar: false, pode_devolver: false }, false, false, false],
      [{ pode_reavaliar: true, pode_devolver: false }, true, false, false],
      [
        {
          pagina: {
            obrigatoria: false,
            motivos: [],
            url: null,
            resultado: 'diverge',
            exigida_na_reavaliacao: true,
          },
        },
        true,
        true,
        true,
      ],
    ] as const) {
      const { r } = await rodar(planilha.cupom, { protocolo: 'C-123' }, { [P.cupom]: okSql(cupomDaEquipe(extra)) })
      expect(r.ok && [r.dados.pode_reavaliar, r.dados.pode_devolver, r.dados.pagina.exigida_na_reavaliacao]).toEqual([
        reavaliar,
        devolver,
        exigida,
      ])
    }
    // Sem as flags do banco (função de antes da revisão): erro_interno, nunca um quadro que o banco recusaria.
    for (const sem of ['pode_reavaliar', 'pode_devolver']) {
      const cupom = Object.fromEntries(Object.entries(cupomDaEquipe()).filter(([chave]) => chave !== sem))
      const { r } = await rodar(planilha.cupom, { protocolo: 'C-123' }, { [P.cupom]: okSql(cupom) })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
    const reenviado = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(cupomDaEquipe({ reenviado_como: 130, reenvio_de: 99 })),
      },
    )
    expect(reenviado.r.ok && reenviado.r.dados).toMatchObject({ reenviado_como: 'C-130', reenvio_de: 'C-99' })
  })

  test('dono anonimizado: sem nome, CPF oculto; a devolução com quem devolveu e a justificativa', async () => {
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(
          cupomDaEquipe({
            participante: {
              id: DONO,
              nome: null,
              cpf_enc: null,
              uf: null,
              situacao: 'ativo',
              conta_dias: 40,
              email_confirmado_dias: null,
              cupons_aprovados: 0,
              anonimizado: true,
            },
            devolucao: {
              motivo: 'itens',
              texto: 'Os itens não conferem com o cupom.',
              status_anterior: 'reprovado',
              por: GESTORA,
              devolvido_em: '2026-10-25T15:00:00+00:00',
              corrigido_em: null,
              justificativa: 'conferido com a Baly',
            },
          }),
        ),
      },
    )
    expect(r.ok && r.dados.participante).toMatchObject({ nome: null, cpf: '***.***.***-**', anonimizado: true })
    expect(r.ok && r.dados.devolucao).toEqual({
      motivo: 'itens',
      texto: 'Os itens não conferem com o cupom.',
      status_anterior: 'reprovado',
      por: { nome: 'Gestora G.', papel: 'gestao', papel_texto: 'Gestão' },
      devolvido_em: '2026-10-25T15:00:00.000Z',
      corrigido_em: null,
      justificativa: 'conferido com a Baly',
    })
  })

  test('página com endereço fora de https → url nula; resposta de outro cupom ou fora da forma → erro_interno', async () => {
    const pagina = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(
          cupomDaEquipe({
            pagina: { obrigatoria: true, url: 'javascript:alert(1)', resultado: null, exigida_na_reavaliacao: true },
          }),
        ),
      },
    )
    expect(pagina.r.ok && pagina.r.dados.pagina.url).toBeNull()
    for (const extra of [{ id: 124 }, { status: 'sumiu' }, { chave: 'x' }, { historico: [{ acao: 'x' }] }]) {
      const { r } = await rodar(planilha.cupom, { protocolo: 'C-123' }, { [P.cupom]: okSql(cupomDaEquipe(extra)) })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test.each([
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('forbidden', '42501'), 'sem_permissao'],
  ])('recusa do banco %j → %s', async (resposta, codigo) => {
    const { r } = await rodar(planilha.cupom, { protocolo: 'C-123' }, { [P.cupom]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('protocolo fora do formato → entrada_invalida sem chamar o banco', async () => {
    for (const protocolo of ['123', 'C-0', 'c-12', 'C-1234567890123', 'C-1 ']) {
      const { r, rpc } = await rodar(planilha.cupom, { protocolo })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    }
  })
})

// ── participantes foto ───────────────────────────────────────────────────────────────────────────────────────────

describe('participantes foto (URL de 60 s, sem reserva; a vista só depois da URL, como a moderação)', () => {
  const caminho = okSql({ ok: true, bucket: 'cupons', path: CAMINHO })
  const vista = okSql({ ok: true })

  function comAssinador(resultado?: UrlDeLeitura) {
    const dublado = assinadorDublado(resultado)
    return { foto: criarServicosDaModeracao({ fotos: dublado.assinador }).participantes.foto, ...dublado }
  }

  test('o banco devolve o caminho só ao serviço, que assina por 60 s e só então grava a vista', async () => {
    const { foto, urlDeLeitura } = comAssinador()
    const antes = Date.now()
    const { r, ordem, rpc, auditor, sessao } = await rodar(
      foto,
      { protocolo: 'C-123', foto_id: FOTO.toUpperCase() },
      { [P.foto]: caminho, [P.fotoVista]: vista },
    )
    expect(ordem.slice(-2)).toEqual([`sql:${P.foto}`, `sql:${P.fotoVista}`])
    const args = { p_actor: auditor, p_session_id: sessao, p_id: 123, p_foto_id: FOTO }
    expect(argsDe(rpc, P.foto)).toEqual(args)
    expect(argsDe(rpc, P.fotoVista)).toEqual(args)
    expect(urlDeLeitura).toHaveBeenCalledExactlyOnceWith(CAMINHO)
    expect(r.ok && r.dados.url).toBe(URL_ASSINADA)
    const expira = r.ok ? Date.parse(r.dados.expira_em) : 0
    expect(expira).toBeGreaterThanOrEqual(antes + VALIDADE_DA_URL_DA_FOTO_S * 1000)
    expect(expira).toBeLessThanOrEqual(Date.now() + VALIDADE_DA_URL_DA_FOTO_S * 1000)
    expect(JSON.stringify(r)).not.toContain(CAMINHO)
  })

  test('arquivo ausente → foto_indisponivel; Storage fora → servico_pausado; nos dois, sem gravar a vista', async () => {
    for (const [resultado, codigo] of [
      [{ ok: false, motivo: 'ausente' }, 'foto_indisponivel'],
      [{ ok: false, motivo: 'indisponivel' }, 'servico_pausado'],
    ] as const) {
      const { foto } = comAssinador(resultado)
      const { r, ordem, deps } = await rodar(
        foto,
        { protocolo: 'C-123', foto_id: FOTO },
        { [P.foto]: caminho, [P.fotoVista]: vista },
      )
      expect(r).toEqual({ ok: false, erro: codigo })
      expect(ordem).not.toContain(`sql:${P.fotoVista}`)
      expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(CAMINHO)
    }
  })

  test('caminho de outra foto, de outro bucket ou fora do formato → erro_interno, sem assinar', async () => {
    for (const resposta of [
      okSql({ ok: true, bucket: 'cupons', path: `${DONO}/${OUTRO}.jpg` }),
      okSql({ ok: true, bucket: 'cupons-upload', path: CAMINHO }),
      okSql({ ok: true, bucket: 'cupons', path: '../segredo.jpg' }),
    ]) {
      const { foto, urlDeLeitura } = comAssinador()
      const { r } = await rodar(
        foto,
        { protocolo: 'C-123', foto_id: FOTO },
        { [P.foto]: resposta, [P.fotoVista]: vista },
      )
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
      expect(urlDeLeitura).not.toHaveBeenCalled()
    }
  })

  test.each([
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('photo_not_found', 'P0002'), 'entrada_invalida'],
  ])('recusa do banco no caminho %j → %s, sem assinar', async (resposta, codigo) => {
    const { foto, urlDeLeitura } = comAssinador()
    const { r } = await rodar(foto, { protocolo: 'C-123', foto_id: FOTO }, { [P.foto]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
    expect(urlDeLeitura).not.toHaveBeenCalled()
  })

  test('a vista recusada depois da assinatura (conflito no meio) → a URL não sai', async () => {
    const { foto } = comAssinador()
    const { r } = await rodar(
      foto,
      { protocolo: 'C-123', foto_id: FOTO },
      { [P.foto]: caminho, [P.fotoVista]: recusaSql('conflict_of_interest') },
    )
    expect(r).toEqual({ ok: false, erro: 'conflito_interesse' })
    expect(JSON.stringify(r)).not.toContain(URL_ASSINADA)
  })
})

// ── participantes reavaliar ──────────────────────────────────────────────────────────────────────────────────────

describe('participantes reavaliar (só a gestão: o recusado vira aprovado, com justificativa)', () => {
  const APROVADO = okSql({
    ok: true,
    id: 123,
    status: 'aprovado',
    pontos_aprovados: 9,
    pontos_creditados: 9,
    brindes_concedidos: 0,
    corrigido: false,
  })

  test('aprovar: só a gestão; protocolo, decisão, página e justificativa aparada; o crédito é o do banco', async () => {
    const { r, rpc, ordem, auditor, sessao } = await rodar(
      planilha.reavaliar,
      { protocolo: 'C-123', decisao: 'aprovar', pagina: 'confere', justificativa: '  a foto confere com os itens  ' },
      { [P.reavaliar]: APROVADO },
    )
    // S-27: sem limite por hora (as decisões da gestão, como a moderação).
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:participantes.reavaliar', `sql:${P.reavaliar}`])
    expect(argsDe(rpc, P.reavaliar)).toEqual({
      p_actor: auditor,
      p_session_id: sessao,
      p_id: 123,
      p_decisao: 'aprovar',
      p_itens: null,
      p_pagina: 'confere',
      p_justificativa: 'a foto confere com os itens',
    })
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 123,
        protocolo: 'C-123',
        status: 'aprovado',
        pontos_aprovados: 9,
        pontos_creditados: 9,
        brindes_concedidos: 0,
        corrigido: false,
      },
    })
  })

  test('corrigir: só SKU e quantidade aprovada vão ao banco; sem página, p_pagina nulo', async () => {
    const itens = [{ sku: 'trad_473', qtd_aprovada: 2 }]
    const { r, rpc } = await rodar(
      planilha.reavaliar,
      { protocolo: 'C-123', decisao: 'corrigir', itens, justificativa: 'só 2 latas no cupom' },
      {
        [P.reavaliar]: okSql({
          ok: true,
          id: 123,
          status: 'aprovado',
          pontos_aprovados: 6,
          pontos_creditados: 6,
          brindes_concedidos: 0,
          corrigido: true,
        }),
      },
    )
    expect(argsDe(rpc, P.reavaliar)).toMatchObject({ p_decisao: 'corrigir', p_itens: itens, p_pagina: null })
    expect(r.ok && r.dados).toMatchObject({ pontos_creditados: 6, corrigido: true })
  })

  test.each([
    ['sem justificativa', { protocolo: 'C-123', decisao: 'aprovar' }, 'justificativa', 'motivo_obrigatorio'],
    [
      'justificativa curta',
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: '  curta  ' },
      'justificativa',
      'motivo_obrigatorio',
    ],
    [
      'justificativa longa',
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'x'.repeat(201) },
      'justificativa',
      'motivo_obrigatorio',
    ],
    [
      'página diverge',
      { protocolo: 'C-123', decisao: 'aprovar', pagina: 'diverge', justificativa: 'a foto confere bem' },
      'pagina',
      'entrada_invalida',
    ],
    [
      'decisão reprovar',
      { protocolo: 'C-123', decisao: 'reprovar', justificativa: 'a foto confere bem' },
      'decisao',
      'entrada_invalida',
    ],
    [
      'corrigir sem itens',
      { protocolo: 'C-123', decisao: 'corrigir', justificativa: 'a foto confere bem' },
      'itens',
      'entrada_invalida',
    ],
  ])('%s → entrada_invalida, sem chamar o banco', async (_caso, entrada, campo, codigo) => {
    const { r, rpc } = await rodar(planilha.reavaliar, entrada, { [P.reavaliar]: APROVADO })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida', campos: { [campo]: codigo } })
    expect(rpc).not.toHaveBeenCalled()
  })

  test.each([
    [excecaoSql('forbidden', '42501'), 'sem_permissao'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('receipt_not_rejected'), 'cupom_nao_recusado'],
    [excecaoSql('receipt_resubmitted'), 'cupom_reenviado'],
    [excecaoSql('key_in_use'), 'chave_em_uso'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [recusaSql('decision_cap'), 'teto_decisoes'],
    [excecaoSql('photo_not_viewed'), 'foto_nao_vista'],
    [excecaoSql('owner_restricted', '42501'), 'conta_nao_aprovavel'],
    [excecaoSql('owner_impeded', '42501'), 'conta_impedida'],
    [excecaoSql('page_pending'), 'pagina_pendente'],
    [excecaoSql('correction_invalid', '22023'), 'correcao_invalida'],
    [excecaoSql('correction_zero', '22023'), 'correcao_zera'],
    [excecaoSql('reason_required', '22023'), 'motivo_obrigatorio'],
    [excecaoSql('invalid_decision', '22023'), 'entrada_invalida'],
    [excecaoSql('canceling statement due to lock timeout', '55P03'), 'tente_novamente'],
  ])('recusa do banco %j → %s', async (resposta, codigo) => {
    const { r } = await rodar(
      planilha.reavaliar,
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere com os itens' },
      { [P.reavaliar]: resposta },
    )
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('resposta de outro cupom ou sem o crédito → erro_interno', async () => {
    for (const resposta of [
      okSql({
        ok: true,
        id: 124,
        status: 'aprovado',
        pontos_aprovados: 9,
        pontos_creditados: 9,
        brindes_concedidos: 0,
        corrigido: false,
      }),
      okSql({ ok: true, id: 123, status: 'aprovado' }),
      okSql({
        ok: true,
        id: 123,
        status: 'reprovado',
        pontos_aprovados: 9,
        pontos_creditados: 9,
        brindes_concedidos: 0,
        corrigido: false,
      }),
    ]) {
      const { r } = await rodar(
        planilha.reavaliar,
        { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere com os itens' },
        { [P.reavaliar]: resposta },
      )
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })
})

// ── participantes corrigir (S-26) ───────────────────────────────────────────────────────────────────────────────

describe('participantes corrigir (S-26: só a gestão corrige os pontos do aprovado, para mais ou para menos)', () => {
  const PARA_MAIS = okSql({
    ok: true,
    id: 123,
    status: 'aprovado',
    direcao: 'mais',
    pontos_antes: 30,
    pontos_depois: 60,
    lancamento: 30,
    brindes_concedidos: 1,
    brindes_cancelados: 0,
    brindes_mantidos: 0,
  })
  const ENTRADA = {
    protocolo: 'C-123',
    itens: [{ sku: 'coco_acai_250', qtd: 30 }],
    justificativa: '  declarou 2 L; a foto mostra 250 ml  ',
  }

  test('para mais: só a gestão; SKU e quantidade vão ao banco, a justificativa aparada; o resultado é o do banco', async () => {
    const { r, rpc, ordem, auditor, sessao } = await rodar(planilha.corrigir, ENTRADA, { [P.corrigir]: PARA_MAIS })
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:participantes.corrigir', `sql:${P.corrigir}`])
    expect(argsDe(rpc, P.corrigir)).toEqual({
      p_actor: auditor,
      p_session_id: sessao,
      p_id: 123,
      p_itens: [{ sku: 'coco_acai_250', qtd: 30 }],
      p_justificativa: 'declarou 2 L; a foto mostra 250 ml',
    })
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 123,
        protocolo: 'C-123',
        status: 'aprovado',
        direcao: 'mais',
        pontos_antes: 30,
        pontos_depois: 60,
        lancamento: 30,
        brindes_concedidos: 1,
        brindes_cancelados: 0,
        brindes_mantidos: 0,
      },
    })
  })

  test('a lista vazia zera: vai ao banco, que estorna e cancela o brinde que deixou de ser devido', async () => {
    const { r, rpc } = await rodar(
      planilha.corrigir,
      { protocolo: 'C-123', itens: [], justificativa: 'a foto é de outra nota fiscal' },
      {
        [P.corrigir]: okSql({
          ok: true,
          id: 123,
          status: 'estornado',
          direcao: 'menos',
          pontos_antes: 30,
          pontos_depois: 0,
          lancamento: -30,
          brindes_concedidos: 0,
          brindes_cancelados: 1,
          brindes_mantidos: 0,
        }),
      },
    )
    expect(argsDe(rpc, P.corrigir)).toMatchObject({ p_itens: [] })
    expect(r.ok && r.dados).toMatchObject({ status: 'estornado', lancamento: -30, brindes_cancelados: 1 })
  })

  test.each([
    ['sem justificativa', { protocolo: 'C-123', itens: [] }, 'justificativa', 'motivo_obrigatorio'],
    ['justificativa curta', { ...ENTRADA, justificativa: '  curta  ' }, 'justificativa', 'motivo_obrigatorio'],
    ['justificativa longa', { ...ENTRADA, justificativa: 'x'.repeat(201) }, 'justificativa', 'motivo_obrigatorio'],
    ['sem itens', { protocolo: 'C-123', justificativa: 'a foto mostra 250 ml' }, 'itens', 'entrada_invalida'],
    ['quantidade zero', { ...ENTRADA, itens: [{ sku: 'coco_acai_250', qtd: 0 }] }, 'itens.0.qtd', 'entrada_invalida'],
    ['quantidade 100', { ...ENTRADA, itens: [{ sku: 'coco_acai_250', qtd: 100 }] }, 'itens.0.qtd', 'entrada_invalida'],
    ['SKU fora do formato', { ...ENTRADA, itens: [{ sku: 'Coco 250', qtd: 1 }] }, 'itens.0.sku', 'entrada_invalida'],
    [
      'produto repetido',
      {
        ...ENTRADA,
        itens: [
          { sku: 'coco_acai_250', qtd: 10 },
          { sku: 'coco_acai_250', qtd: 5 },
        ],
      },
      'itens',
      'correcao_invalida',
    ],
    [
      'mais de 50 itens',
      { ...ENTRADA, itens: Array.from({ length: 51 }, (_, i) => ({ sku: `p_${String(i)}`, qtd: 1 })) },
      'itens',
      'entrada_invalida',
    ],
  ])('%s → entrada_invalida, sem chamar o banco', async (_caso, entrada, campo, codigo) => {
    const { r, rpc } = await rodar(planilha.corrigir, entrada, { [P.corrigir]: PARA_MAIS })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida', campos: { [campo]: codigo } })
    expect(rpc).not.toHaveBeenCalled()
  })

  test.each([
    [excecaoSql('forbidden', '42501'), 'sem_permissao'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('receipt_not_approved'), 'cupom_nao_aprovado'],
    [excecaoSql('receipt_already_corrected'), 'cupom_ja_corrigido'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('photo_not_viewed'), 'foto_nao_vista'],
    [excecaoSql('owner_restricted', '42501'), 'conta_nao_aprovavel'],
    [excecaoSql('owner_impeded', '42501'), 'conta_impedida'],
    [excecaoSql('correction_invalid', '22023'), 'correcao_invalida'],
    [excecaoSql('correction_unchanged', '22023'), 'correcao_sem_mudanca'],
    [excecaoSql('points_cap_reached'), 'teto_de_pontos'],
    [excecaoSql('reason_required', '22023'), 'motivo_obrigatorio'],
    [excecaoSql('canceling statement due to lock timeout', '55P03'), 'tente_novamente'],
  ])('recusa do banco %j → %s', async (resposta, codigo) => {
    const { r } = await rodar(planilha.corrigir, ENTRADA, { [P.corrigir]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('resposta de outro cupom, sem o lançamento ou com status fora da correção → erro_interno', async () => {
    const base = {
      ok: true,
      id: 123,
      status: 'aprovado',
      direcao: 'mais',
      pontos_antes: 30,
      pontos_depois: 60,
      lancamento: 30,
      brindes_concedidos: 1,
      brindes_cancelados: 0,
      brindes_mantidos: 0,
    }
    for (const resposta of [
      { ...base, id: 124 },
      { ok: true, id: 123, status: 'aprovado' },
      { ...base, status: 'reprovado' },
    ]) {
      const { r } = await rodar(planilha.corrigir, ENTRADA, { [P.corrigir]: okSql(resposta) })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })
})

// ── participantes cupom: a correção dos pontos pela gestão (S-26) ──────────────────────────────────────────────────

describe('participantes cupom com a correção da gestão (S-26)', () => {
  const CORRECAO = {
    direcao: 'mais',
    pontos_antes: 30,
    pontos_depois: 60,
    creditados_antes: 30,
    creditados_depois: 60,
    lancamento: 30,
    brindes_concedidos: 1,
    brindes_cancelados: 0,
    brindes_mantidos: 0,
    itens: [
      { sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', qtd: 30, pontos_unit: 2, pontos: 60 },
    ],
    justificativa: 'declarou 2 L; a foto mostra 250 ml',
    por: GESTORA,
    em: '2026-11-30T15:00:00.123456+00:00',
  }

  test('a correção sai com quem corrigiu (papel com o texto) e a justificativa; o quadro é o que o banco diz', async () => {
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      {
        [P.cupom]: okSql(
          cupomDaEquipe({ status: 'aprovado', pontos_aprovados: 60, correcao_gestao: CORRECAO, pode_corrigir: false }),
        ),
      },
    )
    expect(r.ok && r.dados.correcao_gestao).toEqual({
      ...CORRECAO,
      por: { nome: 'Gestora G.', papel: 'gestao', papel_texto: 'Gestão' },
      em: '2026-11-30T15:00:00.123Z',
    })
    expect(r.ok && r.dados.pode_corrigir).toBe(false)
    semNadaProibido(r)
  })

  test('o aprovado ainda não corrigido: sem correção, com o quadro quando o banco oferece', async () => {
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      { [P.cupom]: okSql(cupomDaEquipe({ status: 'aprovado', correcao_gestao: null, pode_corrigir: true })) },
    )
    expect(r.ok && [r.dados.correcao_gestao, r.dados.pode_corrigir]).toEqual([null, true])
  })

  test('antes do `aplicar` (o banco não manda os campos): sem correção, sem o quadro e sem a prévia', async () => {
    const { r } = await rodar(planilha.cupom, { protocolo: 'C-123' }, { [P.cupom]: okSql(cupomDaEquipe()) })
    expect(r.ok && [r.dados.correcao_gestao, r.dados.pode_corrigir, r.dados.correcao_previa]).toEqual([
      null,
      false,
      null,
    ])
  })

  test('a prévia da correção (acumulado, creditados, teto e os brindes de faixa) sai campo a campo', async () => {
    const previa = {
      produtos: [{ sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', pontos: 2, ativo: true }],
      acumulado: 50,
      creditados: 30,
      teto: 200,
      teto_cupom: null,
      brindes: [
        { nome: 'FD Baly Limão + Energito', faixa_pontos: 45, status: 'disponivel', id: 9, endereco_enc: 'v1:x' },
      ],
    }
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      { [P.cupom]: okSql(cupomDaEquipe({ status: 'aprovado', correcao_previa: previa, pode_corrigir: true })) },
    )
    expect(r.ok && r.dados.correcao_previa).toEqual({
      produtos: [{ sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', pontos: 2 }],
      acumulado: 50,
      creditados: 30,
      teto: 200,
      teto_cupom: null,
      brindes: [{ nome: 'FD Baly Limão + Energito', faixa_pontos: 45, status: 'disponivel' }],
    })
    semNadaProibido(r)
  })

  test('correção fora da forma → erro_interno (nada cru sai)', async () => {
    const { r } = await rodar(
      planilha.cupom,
      { protocolo: 'C-123' },
      { [P.cupom]: okSql(cupomDaEquipe({ correcao_gestao: { ...CORRECAO, direcao: 'lado' } })) },
    )
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

// ── S-27: a busca pelo celular e a preparação ──────────────────────────────────────────────────────────────────────

describe('participantes listar pelo celular (S-27: o hash do número completo, sem paginação)', () => {
  const ACHADOS = okSql({ ok: true, itens: [pessoa(DONO, 'Carlos Alberto Mendes', CPF_CIFRADO)], proximo: null })

  test.each([
    ['com DDD e separadores', '(48) 99671-0238'],
    ['só os dígitos', '48996710238'],
    ['com +55', '+55 48 99671-0238'],
    ['do WhatsApp, sem o 9', '+55 48 9671-0238'],
  ])('%s: vai ao banco só o hash dos 11 dígitos; a linha sai como na planilha', async (_caso, busca) => {
    const { r, rpc } = await rodar(planilha.listar, { busca }, { [P.porCelular]: ACHADOS })
    const args = argsDe(rpc, P.porCelular)
    expect(args).toMatchObject({ p_hash: cripto.hmacCelular('48996710238') })
    expect(Object.keys(args).sort()).toEqual(['p_actor', 'p_hash', 'p_session_id'])
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('9671')
    expect(r.ok && r.dados.itens.map((p) => [p.id, p.nome, p.cpf])).toEqual([
      [DONO, 'Carlos Alberto Mendes', '***.982.247-**'],
    ])
    expect(r.ok && r.dados.proximo_cursor).toBeNull()
    semNadaProibido(r)
  })

  test('com cara de celular mas fora do formato, ou com cursor → entrada_invalida, sem chamar o banco', async () => {
    for (const entrada of [
      { busca: '12345678901' },
      { busca: '(48) 3333-4444' },
      { busca: '48996710238', cursor: 'x' },
    ]) {
      const { r, rpc } = await rodar(planilha.listar, entrada, { [P.porCelular]: ACHADOS })
      expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { busca: 'celular_invalido' } })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  test('o nome continua indo pela busca de sempre', async () => {
    const { rpc } = await rodar(planilha.listar, { busca: 'Carlos' }, { [P.listar]: LISTA })
    expect(argsDe(rpc, P.listar)).toMatchObject({ p_busca: 'Carlos' })
  })

  test('antes do aplicar (função ausente) → servico_pausado; a busca pelo nome não muda', async () => {
    const { r } = await rodar(
      planilha.listar,
      { busca: '48996710238' },
      {
        [P.porCelular]: excecaoSql('Could not find the function', 'PGRST202'),
      },
    )
    expect(r).toEqual({ ok: false, erro: 'servico_pausado' })
  })
})

describe('participantes prepararCelulares (S-27, só a gestão: um lote por chamada)', () => {
  const OUTRO_DONO = 'bbbbbbbb-0000-4000-8000-000000000009'
  const pendentes = (faltam: number) =>
    okSql({
      ok: true,
      itens: [
        { id: DONO, telefone_enc: cripto.cifrar('48996710238', `profiles.telefone_enc:${DONO}`) },
        // A cifra de outra linha (AAD errada) e um texto fora do formato: contados e registrados, sem o número.
        { id: OUTRO_DONO, telefone_enc: cripto.cifrar('11987654321', `profiles.telefone_enc:${DONO}`) },
        { id: OUTRO, telefone_enc: cripto.cifrar('123', `profiles.telefone_enc:${OUTRO}`) },
      ],
      faltam,
    })

  test('decifra com a AAD de cada perfil, grava os hashes e conta os que não abrem', async () => {
    const { r, rpc, deps } = await rodar(
      planilha.prepararCelulares,
      {},
      {
        [P.celularesPendentes]: pendentes(3),
        [P.preencherCelulares]: okSql({ ok: true, gravados: 1 }),
      },
    )
    expect(argsDe(rpc, P.celularesPendentes)).toMatchObject({ p_limite: 500, p_depois: null })
    const enviados = argsDe(rpc, P.preencherCelulares).p_itens
    expect(enviados).toMatchObject([{ id: DONO, hash: cripto.hmacCelular('48996710238') }])
    expect(Array.isArray(enviados) && enviados.length).toBe(1)
    // Lote incompleto (3 de 500): foi o último, sem cursor.
    expect(r).toEqual({ ok: true, dados: { gravados: 1, ignorados: 2, faltam: 2, proximo: null } })
    expect(JSON.stringify(r)).not.toContain('48996710238')
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain('48996710238')
  })

  test('nada pendente: não chama o preenchimento', async () => {
    const { r, rpc } = await rodar(
      planilha.prepararCelulares,
      {},
      {
        [P.celularesPendentes]: okSql({ ok: true, itens: [], faltam: 0 }),
      },
    )
    expect(rpc.mock.calls.map(([nome]) => nome)).not.toContain(P.preencherCelulares)
    expect(r).toEqual({ ok: true, dados: { gravados: 0, ignorados: 0, faltam: 0, proximo: null } })
  })

  test('lote cheio: o cursor do próximo é o último id lido (o que não abriu fica para trás); o cursor vai ao banco', async () => {
    const ids = Array.from({ length: 500 }, (_, i) => `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const { r, rpc } = await rodar(
      planilha.prepararCelulares,
      { depois: 'CCCCCCCC-0000-4000-8000-000000000999' },
      {
        [P.celularesPendentes]: okSql({
          ok: true,
          itens: ids.map((id) => ({ id, telefone_enc: 'v1:a:b:c' })),
          faltam: 900,
        }),
      },
    )
    expect(argsDe(rpc, P.celularesPendentes)).toMatchObject({ p_depois: 'cccccccc-0000-4000-8000-000000000999' })
    expect(r).toEqual({ ok: true, dados: { gravados: 0, ignorados: 500, faltam: 900, proximo: ids[499] } })
  })

  test('quantos faltam, para o quadro da gestão: só a contagem (limite 0, nenhuma cifra pedida)', async () => {
    const { r, rpc } = await rodar(
      planilha.celularesPendentes,
      {},
      {
        [P.celularesPendentes]: okSql({ ok: true, itens: [], faltam: 7 }),
      },
    )
    expect(argsDe(rpc, P.celularesPendentes)).toMatchObject({ p_limite: 0, p_depois: null })
    expect(r).toEqual({ ok: true, dados: { faltam: 7 } })
  })
})
