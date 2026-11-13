import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { MensagemDeEmail, ResultadoDoTransporte, TransporteDeEmail } from '../email/envio.ts'
import type { Dependencias } from '../nucleo/servico.ts'
import { contexto, emailExcluido, montarEquipe } from './dubles.fixture.ts'
import type { Equipe } from './dubles.fixture.ts'
import { admin } from './index.ts'

/**
 * Atendimento LGPD pela gestão (S-10, P-298): listar, ver, liberar a cópia, excluir (SQL → e-mail da exclusão → Auth →
 * fim do login) e responder sem atender. As regras do banco são provadas no pgTAP 018 da frente B; aqui, o serviço.
 */

let eq: Equipe
const CTX = contexto()
const AGORA = new Date('2026-11-12T10:00:00-03:00')
const CPF_GESTAO = '52998224725'
const CPF_TITULAR = '11144477735'
const EMAIL_DO_TITULAR = 'titular@teste.local'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(AGORA)
  eq = montarEquipe()
})

afterEach(() => {
  vi.useRealTimers()
})

type Chamavel<T> = (d: Dependencias, c: { entrada: unknown; token: string | null; ctx: typeof CTX }) => T

function chamar<T>(servico: Chamavel<T>, token: string, entrada: unknown = {}, deps: Dependencias = eq.deps): T {
  return servico(deps, { entrada, token, ctx: CTX })
}

function gestao() {
  const uid = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
  return { uid, token: eq.sessao(uid, 'aal2') }
}

function titular() {
  return eq.participante(EMAIL_DO_TITULAR, CPF_TITULAR)
}

function titular2() {
  return eq.participante('titular2@teste.local', '39053344705')
}

/** Transporte de e-mail dublado: nada sai; guarda o que seria enviado. */
function transporte(resposta: ResultadoDoTransporte | 'lancar' = { ok: true }) {
  const enviadas: MensagemDeEmail[] = []
  const t = {
    enviar: vi.fn((m: MensagemDeEmail): Promise<ResultadoDoTransporte> => {
      enviadas.push(m)
      return resposta === 'lancar' ? Promise.reject(new Error(`falhou para ${m.para}`)) : Promise.resolve(resposta)
    }),
    fechar: vi.fn<() => void>(),
  } satisfies TransporteDeEmail
  return { t, enviadas, deps: { ...eq.deps, email: () => t } satisfies Dependencias }
}

/** O que o serviço registrou (o `falhou` do adaptador), num texto só. */
function registros(): string {
  return JSON.stringify(eq.deps.falhou.mock.calls)
}

describe('admin lgpd listar (S-10): campos do atendimento, prazo em São Paulo e totais', () => {
  test('prazo como fim do dia em SP, situação do prazo só no pendente, totais do banco; sem user_id', async () => {
    const { token } = gestao()
    const uid = titular()
    const vencido = eq.pedidoLgpd(uid, 'acesso', { em: '2026-10-20T13:00:00.000Z' })
    const vencendo = eq.pedidoLgpd(uid, 'exclusao', { em: '2026-10-29T13:00:00.000Z' })
    eq.pedidoLgpd(uid, 'acesso', {
      status: 'executado',
      executado_em: '2026-11-10T13:00:00.000Z',
      disponivel_ate: '2026-11-17T13:00:00.000Z',
      baixado_em: '2026-11-11T13:00:00.000Z',
    })
    eq.pedidoLgpd(uid, 'exclusao', {
      status: 'respondido',
      executado_em: '2026-11-10T13:00:00.000Z',
      resposta_motivo: 'obrigacao_legal',
    })
    // Exclusão executada com o Auth falhando (dados apagados, acesso ainda aberto) e outra já concluída.
    const aConcluir = eq.pedidoLgpd(titular2(), 'exclusao', {
      status: 'executado',
      executado_em: '2026-11-11T13:00:00.000Z',
    })
    const concluida = eq.pedidoLgpd(titular2(), 'exclusao', {
      status: 'executado',
      executado_em: '2026-11-11T12:00:00.000Z',
      login_encerrado_em: '2026-11-11T12:00:01.000Z',
    })
    const novo = eq.pedidoLgpd(uid, 'acesso')

    const r = await chamar(admin.lgpdListar, token)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados).toMatchObject({ pendentes: 3, vencendo: 1, vencidos: 1, a_concluir: 1, proximo_cursor: null })
    const porProtocolo = new Map(r.dados.itens.map((p) => [p.protocolo, p]))
    expect(porProtocolo.get(novo.protocolo)).toEqual({
      protocolo: novo.protocolo,
      tipo: 'acesso',
      status: 'pendente',
      em: AGORA.toISOString(),
      // aberto em 12/11 → até 27/11, fim do dia em São Paulo
      prazo_ate: '2026-11-28T02:59:59.000Z',
      prazo_situacao: 'em_dia',
      executado_em: null,
      disponivel_ate: null,
      baixado_em: null,
      resposta_motivo: null,
      a_concluir: false,
    })
    expect(porProtocolo.get(vencido.protocolo)?.prazo_situacao).toBe('vencido')
    expect(porProtocolo.get(vencendo.protocolo)?.prazo_situacao).toBe('vencendo')
    const respondido = r.dados.itens.find((p) => p.status === 'respondido')
    expect(respondido).toMatchObject({ resposta_motivo: 'obrigacao_legal', prazo_situacao: null, a_concluir: false })
    expect(r.dados.itens.find((p) => p.status === 'executado' && p.tipo === 'acesso')).toMatchObject({
      disponivel_ate: '2026-11-17T13:00:00.000Z',
      baixado_em: '2026-11-11T13:00:00.000Z',
      prazo_situacao: null,
      a_concluir: false,
    })
    // Só a exclusão executada com o acesso ainda aberto fica "a concluir"; a data do fim do login não sai na lista.
    expect(porProtocolo.get(aConcluir.protocolo)).toMatchObject({ status: 'executado', a_concluir: true })
    expect(porProtocolo.get(concluida.protocolo)).toMatchObject({ status: 'executado', a_concluir: false })
    expect(porProtocolo.get(vencendo.protocolo)?.a_concluir).toBe(false)
    for (const item of r.dados.itens) expect(item).not.toHaveProperty('login_encerrado_em')
    const texto = JSON.stringify(r)
    expect(texto).not.toContain(uid)
    expect(texto).not.toContain(EMAIL_DO_TITULAR)
  })

  /** Um item completo e válido, como o banco manda (`prazo_ate` é `date`). */
  const ITEM_DO_BANCO = {
    protocolo: 'LGPD-000100',
    tipo: 'exclusao',
    status: 'executado',
    em: '2026-11-12T13:00:00.000Z',
    prazo_ate: '2026-11-27',
    executado_em: '2026-11-12T14:00:00.000Z',
    disponivel_ate: null,
    baixado_em: null,
    resposta_motivo: null,
    login_encerrado_em: null,
  }
  const TOTAIS = { proximo_antes_de: null, pendentes: 0, vencendo: 0, vencidos: 0, a_concluir: 1 }

  function bancoResponde(resposta: unknown): void {
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'lgpd_requests_list'
        ? Promise.resolve({ data: resposta, error: null })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
  }

  test('o item completo do banco passa: prazo como fim do dia em SP e a_concluir do fim do login', async () => {
    const { token } = gestao()
    bancoResponde({ itens: [ITEM_DO_BANCO], ...TOTAIS })
    const r = await chamar(admin.lgpdListar, token)
    expect(r.ok && r.dados).toEqual({
      itens: [
        {
          protocolo: 'LGPD-000100',
          tipo: 'exclusao',
          status: 'executado',
          em: '2026-11-12T13:00:00.000Z',
          prazo_ate: '2026-11-28T02:59:59.000Z',
          prazo_situacao: null,
          executado_em: '2026-11-12T14:00:00.000Z',
          disponivel_ate: null,
          baixado_em: null,
          resposta_motivo: null,
          a_concluir: true,
        },
      ],
      proximo_cursor: null,
      pendentes: 0,
      vencendo: 0,
      vencidos: 0,
      a_concluir: 1,
    })
  })

  test.each([
    ['totais que não são número', { itens: [], ...TOTAIS, vencidos: 'x' }],
    ['sem o total a concluir', { itens: [], ...TOTAIS, a_concluir: undefined }],
    ['item sem o fim do login', { itens: [{ ...ITEM_DO_BANCO, login_encerrado_em: undefined }], ...TOTAIS }],
  ])('resposta do banco fora da forma (%s) → erro_interno', async (_nome, resposta) => {
    const { token } = gestao()
    bancoResponde(resposta)
    expect(await chamar(admin.lgpdListar, token)).toEqual({ ok: false, erro: 'erro_interno' })
  })

  test.each(['2026-11-27T00:00:00Z', '27/11/2026', '2026-11-27 ', 'x2026-11-27'])(
    'prazo que não é só o dia (%j) → erro_interno pela forma, sem exceção no cálculo do prazo',
    async (prazo) => {
      const { token } = gestao()
      // O item é completo e válido: só o prazo está errado (sem a regex do dia, o cálculo do fim do dia lançaria).
      bancoResponde({ itens: [{ ...ITEM_DO_BANCO, prazo_ate: prazo }], ...TOTAIS })
      expect(await chamar(admin.lgpdListar, token)).toEqual({ ok: false, erro: 'erro_interno' })
      expect(eq.deps.falhou).not.toHaveBeenCalled()
    },
  )
})

describe('admin lgpd ver (S-10): o pedido e o que trava a exclusão, só por protocolos', () => {
  test('exclusão pendente com cupons na fila, brinde a caminho, acesso pendente e brindes a cancelar: travada', async () => {
    const { token } = gestao()
    const uid = titular()
    const acesso = eq.pedidoLgpd(uid, 'acesso')
    const pedido = eq.pedidoLgpd(
      uid,
      'exclusao',
      {},
      {
        cuponsNaFila: ['C-12', 'C-13'],
        brindesACaminho: ['BALY-2026-000001'],
        brindesACancelar: [{ protocolo: 'BALY-2026-000002', status: 'separado' }],
        brindesEntregues: 2,
      },
    )
    const r = await chamar(admin.lgpdVer, token, { protocolo: pedido.protocolo })
    expect(r).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        tipo: 'exclusao',
        status: 'pendente',
        em: AGORA.toISOString(),
        prazo_ate: '2026-11-28T02:59:59.000Z',
        prazo_situacao: 'em_dia',
        executado_em: null,
        executado_por_nome: null,
        disponivel_ate: null,
        baixado_em: null,
        resposta_motivo: null,
        login_encerrado_em: null,
        conta: 'ativa',
        acesso_pendente: acesso.protocolo,
        cupons_na_fila: ['C-12', 'C-13'],
        cupons_na_fila_total: 2,
        brindes_a_caminho: ['BALY-2026-000001'],
        brindes_a_cancelar: [{ protocolo: 'BALY-2026-000002', status: 'separado' }],
        brindes_entregues: 2,
        travas: [
          { tipo: 'acesso_pendente', protocolo: acesso.protocolo },
          { tipo: 'cupons_na_fila', protocolos: ['C-12', 'C-13'], mais: 0 },
          { tipo: 'brindes_a_caminho', protocolos: ['BALY-2026-000001'] },
        ],
        // Com trava, excluir não é ação do pedido; responder sem atender continua.
        acoes: { liberar: false, excluir: false, concluir_exclusao: false, responder: true },
      },
    })
    expect(JSON.stringify(r)).not.toContain(uid)
    expect(JSON.stringify(r)).not.toContain(EMAIL_DO_TITULAR)
    expect(eq.acessos).toContainEqual({ uid: expect.any(String) as string, rota: 'admin.lgpdVer' })
  })

  test('acesso pendente: só liberar; titular já excluído: nenhuma ação; quem atendeu sai pelo nome da equipe', async () => {
    const { uid: gestor, token } = gestao()
    const uid = titular()
    const acesso = eq.pedidoLgpd(uid, 'acesso')
    const lido = await chamar(admin.lgpdVer, token, { protocolo: acesso.protocolo })
    expect(lido.ok && lido.dados.acoes).toEqual({
      liberar: true,
      excluir: false,
      concluir_exclusao: false,
      responder: false,
    })
    const estado = eq.titulares.get(uid)
    if (estado === undefined) throw new Error('titular')
    estado.anonimizado = true
    const excluido = await chamar(admin.lgpdVer, token, { protocolo: acesso.protocolo })
    expect(excluido.ok && excluido.dados.conta).toBe('excluida')
    expect(excluido.ok && excluido.dados.acoes.liberar).toBe(false)

    const exclusao = eq.pedidoLgpd(uid, 'exclusao', {
      status: 'executado',
      executado_em: AGORA.toISOString(),
      executado_por: gestor,
    })
    const executado = await chamar(admin.lgpdVer, token, { protocolo: exclusao.protocolo })
    expect(executado.ok && executado.dados).toMatchObject({
      executado_por_nome: 'Pessoa gestao',
      login_encerrado_em: null,
      acoes: { liberar: false, excluir: false, concluir_exclusao: true, responder: false },
    })
  })

  test('protocolo fora da forma → entrada_invalida, sem chamar o banco; inexistente → pedido_lgpd_nao_encontrado', async () => {
    const { token } = gestao()
    for (const protocolo of ['LGPD-1', 'C-123', 'LGPD-000123 ', "LGPD-000123' or 1=1", 123]) {
      expect(await chamar(admin.lgpdVer, token, { protocolo })).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(eq.funcoesChamadas()).not.toContain('lgpd_request_detail')
    expect(await chamar(admin.lgpdVer, token, { protocolo: 'LGPD-999999' })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_nao_encontrado',
    })
    expect(await chamar(admin.lgpdVer, token, { protocolo: 'LGPD-000100', user_id: 'x' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})

describe('admin lgpd ver (S-10): o que trava a exclusão vem do núcleo (o banco recusa de novo, sob trava)', () => {
  async function ver(token: string, protocolo: string) {
    const r = await chamar(admin.lgpdVer, token, { protocolo })
    if (!r.ok) throw new Error(r.erro)
    return r.dados
  }

  test('sem trava: nenhuma trava, e excluir e responder são ações do pedido', async () => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    const d = await ver(token, pedido.protocolo)
    expect(d.travas).toEqual([])
    expect(d.acoes).toEqual({ liberar: false, excluir: true, concluir_exclusao: false, responder: true })
  })

  test('cada trava, na ordem: conta, acesso pendente, cupons na fila (com o que passou da lista), brindes a caminho', async () => {
    const { token } = gestao()
    const uid = titular()
    const acesso = eq.pedidoLgpd(uid, 'acesso')
    // O banco manda até 50 protocolos e o total: os que passaram da lista viram "e mais N".
    const cupons = Array.from({ length: 52 }, (_, i) => `C-${String(i + 1).padStart(6, '0')}`)
    const pedido = eq.pedidoLgpd(
      uid,
      'exclusao',
      {},
      { situacao: 'sinalizado', cuponsNaFila: cupons, brindesACaminho: ['R-000009'] },
    )
    const d = await ver(token, pedido.protocolo)
    expect(d.travas).toEqual([
      { tipo: 'conta', conta: 'sinalizada' },
      { tipo: 'acesso_pendente', protocolo: acesso.protocolo },
      { tipo: 'cupons_na_fila', protocolos: cupons.slice(0, 50), mais: 2 },
      { tipo: 'brindes_a_caminho', protocolos: ['R-000009'] },
    ])
    expect(d.acoes).toEqual({ liberar: false, excluir: false, concluir_exclusao: false, responder: true })

    const outro = titular2()
    const bloqueada = eq.pedidoLgpd(outro, 'exclusao', {}, { situacao: 'bloqueado' })
    const b = await ver(token, bloqueada.protocolo)
    expect(b.travas).toEqual([{ tipo: 'conta', conta: 'bloqueada' }])
    expect(b.acoes.excluir).toBe(false)
  })

  test('sem exclusão pendente (acesso, exclusão atendida ou respondida): nenhuma trava, mesmo com a conta sinalizada', async () => {
    const { token } = gestao()
    const uid = eq.participante('sinalizado@teste.local', '39053344705')
    const acesso = eq.pedidoLgpd(uid, 'acesso', {}, { situacao: 'sinalizado', cuponsNaFila: ['C-7'] })
    const respondida = eq.pedidoLgpd(uid, 'exclusao', { status: 'respondido', resposta_motivo: 'analise_de_fraude' })
    const atendida = eq.pedidoLgpd(uid, 'exclusao', { status: 'executado', executado_em: AGORA.toISOString() })
    for (const p of [acesso, respondida, atendida]) {
      const d = await ver(token, p.protocolo)
      expect(d.travas).toEqual([])
      expect(d.acoes.excluir).toBe(false)
    }
  })
})

describe('admin lgpd liberar (S-10): o titular baixa no site por 7 dias; a gestão nunca vê os dados', () => {
  test('acesso pendente → disponível até o fim do 7º dia em SP, e-mail na fila só com o protocolo; repetir → repetido', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'acesso')
    const r = await chamar(admin.lgpdLiberar, token, { protocolo: pedido.protocolo })
    // Liberado em 12/11 às 10:00 (SP) → até 19/11 às 23:59:59 (SP), como o banco calcula; o núcleo repassa a data dele.
    const ate = '2026-11-20T02:59:59.000Z'
    expect(r).toEqual({ ok: true, dados: { protocolo: pedido.protocolo, disponivel_ate: ate, repetido: false } })
    expect(eq.filaDeEmail).toEqual([
      { uid, modelo: 'lgpd_liberado', dados: { protocolo: pedido.protocolo, disponivel_ate: ate } },
    ])
    expect(await chamar(admin.lgpdLiberar, token, { protocolo: pedido.protocolo })).toEqual({
      ok: true,
      dados: { protocolo: pedido.protocolo, disponivel_ate: ate, repetido: true },
    })
    expect(eq.filaDeEmail).toHaveLength(1)
    expect(eq.acessos.filter((a) => a.rota === 'admin.lgpdLiberar')).toHaveLength(2)
    const args = eq.chamadasSql.find((c) => c.funcao === 'lgpd_liberar')?.args ?? {}
    expect(Object.keys(args).sort()).toEqual(['p_actor', 'p_protocolo', 'p_session_id'])
  })

  test('recusas: exclusão → pedido_lgpd_tipo_errado; titular excluído → titular_excluido; inexistente', async () => {
    const { token } = gestao()
    const uid = titular()
    const exclusao = eq.pedidoLgpd(uid, 'exclusao')
    expect(await chamar(admin.lgpdLiberar, token, { protocolo: exclusao.protocolo })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_tipo_errado',
    })
    const acesso = eq.pedidoLgpd(uid, 'acesso', {}, { anonimizado: true })
    expect(await chamar(admin.lgpdLiberar, token, { protocolo: acesso.protocolo })).toEqual({
      ok: false,
      erro: 'titular_excluido',
    })
    expect(await chamar(admin.lgpdLiberar, token, { protocolo: 'LGPD-999999' })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_nao_encontrado',
    })
    expect(eq.filaDeEmail).toEqual([])
  })
})

describe('admin lgpd excluir (S-10): SQL → e-mail da exclusão → Auth → fim do login', () => {
  test('caminho feliz: o e-mail sai antes de trocar o e-mail no Auth; user_id e e-mail nunca saem', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(
      uid,
      'exclusao',
      {},
      { brindesACancelar: [{ protocolo: 'BALY-2026-000002', status: 'disponivel' }] },
    )
    const { t, enviadas, deps } = transporte()
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)
    expect(r).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        repetido: false,
        cancelados: 1,
        login_encerrado: true,
        email_enviado: true,
      },
    })
    // O e-mail foi para o endereço que o titular tinha, com o texto aprovado e só o protocolo.
    expect(enviadas).toHaveLength(1)
    expect(enviadas[0]?.para).toBe(EMAIL_DO_TITULAR)
    expect(enviadas[0]?.assunto).toBe('Seus dados foram excluídos · Baly Energia Boa Sempre Volta')
    expect(enviadas[0]?.texto).toContain(`Atendemos o seu pedido ${pedido.protocolo}`)
    expect(t.fechar).toHaveBeenCalledTimes(1)
    // Ordem: o e-mail antes da troca no Auth (depois dela, o endereço não existe mais).
    const update = eq.auth.admin.updateUserById
    expect(update).toHaveBeenCalledWith(uid, {
      email: emailExcluido(uid),
      email_confirm: true,
      ban_duration: '876000h',
    })
    expect(t.enviar.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0] ?? 0)
    const funcoes = eq.funcoesChamadas().filter((f) => f.startsWith('lgpd_'))
    expect(funcoes).toEqual(['lgpd_anonymize', 'lgpd_login_encerrado'])
    expect(eq.usuarios.get(uid)?.email).toBe(emailExcluido(uid))
    expect(eq.pedidosLgpd.find((p) => p.id === pedido.id)?.login_encerrado_em).toBe(AGORA.toISOString())
    // Nem a resposta nem os registros levam o user_id ou o e-mail.
    for (const texto of [JSON.stringify(r), registros()]) {
      expect(texto).not.toContain(uid)
      expect(texto).not.toContain(EMAIL_DO_TITULAR)
    }
    expect(eq.acessos).toContainEqual({ uid: expect.any(String) as string, rota: 'admin.lgpdExcluir' })
  })

  test('sem transporte (CLI, dev): não lê o e-mail no Auth, não envia, conclui com email_enviado false', async () => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo })
    expect(r).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        repetido: false,
        cancelados: 0,
        login_encerrado: true,
        email_enviado: false,
      },
    })
    expect(eq.auth.admin.getUserById).not.toHaveBeenCalled()
    expect(eq.auth.admin.updateUserById).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['recusa do servidor', { ok: false, codigo: 'smtp_indisponivel', permanente: false, interromper: true } as const],
    ['exceção do transporte', 'lancar' as const],
  ])('falha do e-mail (%s) não impede: email_enviado false, Auth e fim do login seguem', async (_nome, resposta) => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'exclusao')
    const { deps, t } = transporte(resposta)
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)
    expect(r).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        repetido: false,
        cancelados: 0,
        login_encerrado: true,
        email_enviado: false,
      },
    })
    expect(t.enviar).toHaveBeenCalledTimes(1)
    expect(t.fechar).toHaveBeenCalledTimes(1)
    expect(eq.usuarios.get(uid)?.email).toBe(emailExcluido(uid))
    expect(registros()).not.toContain(EMAIL_DO_TITULAR)
  })

  test('fábrica do transporte que lança ou fechar que lança: não trava a exclusão (Auth e fim do login seguem)', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'exclusao')
    const quebrada: Dependencias = {
      ...eq.deps,
      email: () => {
        throw new Error('smtp_mal_configurado')
      },
    }
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, quebrada)
    expect(r.ok && r.dados).toMatchObject({ repetido: false, login_encerrado: true, email_enviado: false })
    expect(eq.usuarios.get(uid)?.email).toBe(emailExcluido(uid))
    expect(eq.funcoesChamadas().filter((f) => f === 'lgpd_login_encerrado')).toHaveLength(1)

    const outro = titular2()
    const segundo = eq.pedidoLgpd(outro, 'exclusao')
    const { t, deps } = transporte()
    t.fechar.mockImplementation(() => {
      throw new Error('pool')
    })
    const r2 = await chamar(admin.lgpdExcluir, token, { protocolo: segundo.protocolo }, deps)
    // O e-mail saiu antes do fechar: conta como enviado, e o fechar que lança fica só no registro.
    expect(r2.ok && r2.dados).toMatchObject({ login_encerrado: true, email_enviado: true })
    expect(eq.usuarios.get(outro)?.email).toBe(emailExcluido(outro))
    expect(registros()).toContain('lgpd_exclusao email.fechar.Error')
  })

  test('Auth trocado mas o banco não confere (lgpd_login_not_closed) → login_nao_encerrado', async () => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    const original = eq.deps.sql.rpc.getMockImplementation()
    eq.deps.sql.rpc.mockImplementation((funcao, args) =>
      funcao === 'lgpd_login_encerrado'
        ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'lgpd_login_not_closed' } })
        : (original?.(funcao, args) ?? Promise.resolve({ data: null, error: null })),
    )
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo })).toEqual({
      ok: false,
      erro: 'login_nao_encerrado',
    })
  })

  test('falha do Auth → login_nao_encerrado (dados apagados), sem lgpd_login_encerrado; repetir conclui', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'exclusao')
    eq.controle.erroNoUpdateDoAuth = { name: 'AuthApiError', status: 500, code: 'unexpected_failure', message: uid }
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo })
    expect(r).toEqual({ ok: false, erro: 'login_nao_encerrado' })
    expect(eq.funcoesChamadas()).not.toContain('lgpd_login_encerrado')
    expect(eq.titulares.get(uid)?.anonimizado).toBe(true)
    expect(registros()).toContain('updateUserById: 500 unexpected_failure')
    expect(registros()).not.toContain(uid)

    eq.controle.erroNoUpdateDoAuth = null
    const repetido = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo })
    expect(repetido).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        repetido: true,
        cancelados: 0,
        login_encerrado: true,
        email_enviado: false,
      },
    })
    expect(eq.funcoesChamadas().filter((f) => f === 'lgpd_login_encerrado')).toHaveLength(1)
  })

  test('limite do Auth (429) também vira login_nao_encerrado: a tela oferece repetir', async () => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    eq.controle.erroNoUpdateDoAuth = { name: 'AuthApiError', status: 429, code: 'over_request_rate_limit', message: '' }
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo })).toEqual({
      ok: false,
      erro: 'login_nao_encerrado',
    })
  })

  test('repetir depois de concluído não chama o Auth nem envia e-mail (email_enviado null: nada foi tentado)', async () => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    const { deps, t } = transporte()
    expect((await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)).ok).toBe(true)
    eq.auth.admin.updateUserById.mockClear()
    eq.auth.admin.getUserById.mockClear()
    t.enviar.mockClear()
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)
    expect(r).toEqual({
      ok: true,
      dados: {
        protocolo: pedido.protocolo,
        repetido: true,
        cancelados: 0,
        login_encerrado: true,
        email_enviado: null,
      },
    })
    expect(eq.auth.admin.updateUserById).not.toHaveBeenCalled()
    expect(eq.auth.admin.getUserById).not.toHaveBeenCalled()
    expect(t.enviar).not.toHaveBeenCalled()
  })

  test('e-mail já trocado no Auth (o banco não gravou o fim do login): não envia de novo e conclui', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'exclusao', { status: 'executado', executado_em: AGORA.toISOString() })
    const u = eq.usuarios.get(uid)
    if (u === undefined) throw new Error('titular')
    u.email = emailExcluido(uid)
    const { deps, t } = transporte()
    const r = await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)
    expect(r.ok && r.dados).toMatchObject({ repetido: true, login_encerrado: true, email_enviado: false })
    expect(t.enviar).not.toHaveBeenCalled()
  })

  test.each([
    ['conta sinalizada', { situacao: 'sinalizado' as const }, 'exclusao_conta_sinalizada'],
    ['conta bloqueada', { situacao: 'bloqueado' as const }, 'exclusao_conta_bloqueada'],
    ['cupom na fila', { cuponsNaFila: ['C-7'] }, 'cupom_na_fila'],
    ['brinde a caminho', { brindesACaminho: ['BALY-2026-000009'] }, 'brinde_a_caminho'],
  ])('recusa do banco (%s) → %s, sem Auth nem e-mail', async (_nome, estado, codigo) => {
    const { token } = gestao()
    const pedido = eq.pedidoLgpd(titular(), 'exclusao', {}, estado)
    const { deps, t } = transporte()
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: pedido.protocolo }, deps)).toEqual({
      ok: false,
      erro: codigo,
    })
    expect(eq.auth.admin.updateUserById).not.toHaveBeenCalled()
    expect(t.enviar).not.toHaveBeenCalled()
  })

  test('acesso pendente do titular → acesso_lgpd_pendente; acesso → tipo errado; respondido → não pendente', async () => {
    const { token } = gestao()
    const uid = titular()
    const acesso = eq.pedidoLgpd(uid, 'acesso')
    const exclusao = eq.pedidoLgpd(uid, 'exclusao')
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: exclusao.protocolo })).toEqual({
      ok: false,
      erro: 'acesso_lgpd_pendente',
    })
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: acesso.protocolo })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_tipo_errado',
    })
    const respondido = eq.pedidoLgpd(uid, 'exclusao', { status: 'respondido', resposta_motivo: 'obrigacao_legal' })
    expect(await chamar(admin.lgpdExcluir, token, { protocolo: respondido.protocolo })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_nao_pendente',
    })
  })
})

describe('admin lgpd responder (S-10): só exclusão, motivo de lista fixa', () => {
  test('exclusão pendente → respondido com o motivo; e-mail na fila só com o protocolo', async () => {
    const { token } = gestao()
    const uid = titular()
    const pedido = eq.pedidoLgpd(uid, 'exclusao')
    const r = await chamar(admin.lgpdResponder, token, { protocolo: pedido.protocolo, motivo: 'analise_de_fraude' })
    expect(r).toEqual({ ok: true, dados: { protocolo: pedido.protocolo, motivo: 'analise_de_fraude' } })
    expect(eq.filaDeEmail).toEqual([{ uid, modelo: 'lgpd_respondido', dados: { protocolo: pedido.protocolo } }])
    expect(eq.acessos).toContainEqual({ uid: expect.any(String) as string, rota: 'admin.lgpdResponder' })
    expect(
      await chamar(admin.lgpdResponder, token, { protocolo: pedido.protocolo, motivo: 'obrigacao_legal' }),
    ).toEqual({ ok: false, erro: 'pedido_lgpd_nao_pendente' })
  })

  test('motivo fora da lista ou texto livre → entrada_invalida antes do banco; acesso → tipo errado', async () => {
    const { token } = gestao()
    const uid = titular()
    const exclusao = eq.pedidoLgpd(uid, 'exclusao')
    for (const motivo of ['outro', 'Sua conta tem fraude', '', null]) {
      expect(await chamar(admin.lgpdResponder, token, { protocolo: exclusao.protocolo, motivo })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(eq.funcoesChamadas()).not.toContain('lgpd_responder')
    const acesso = eq.pedidoLgpd(uid, 'acesso')
    expect(
      await chamar(admin.lgpdResponder, token, { protocolo: acesso.protocolo, motivo: 'obrigacao_legal' }),
    ).toEqual({ ok: false, erro: 'pedido_lgpd_tipo_errado' })
  })
})

describe('papel (S-10): só a gestão, com aal2, e cada leitura e ação registra o acesso', () => {
  const SERVICOS = [
    ['admin.lgpdListar', admin.lgpdListar, () => ({})],
    ['admin.lgpdVer', admin.lgpdVer, (p: string) => ({ protocolo: p })],
    ['admin.lgpdLiberar', admin.lgpdLiberar, (p: string) => ({ protocolo: p })],
    ['admin.lgpdExcluir', admin.lgpdExcluir, (p: string) => ({ protocolo: p })],
    ['admin.lgpdResponder', admin.lgpdResponder, (p: string) => ({ protocolo: p, motivo: 'obrigacao_legal' })],
  ] as const

  test.each(SERVICOS)('%s: participante, auditor, logística e leitura → sem_permissao; aal1 → mfa', async (...args) => {
    const [, servico, entrada] = args
    const pedido = eq.pedidoLgpd(titular(), 'exclusao')
    const pedro = eq.participante('pedro@teste.local', '39053344705')
    const chamada = (token: string) =>
      (servico as Chamavel<Promise<{ ok: boolean }>>)(eq.deps, {
        entrada: entrada(pedido.protocolo),
        token,
        ctx: CTX,
      })
    expect(await chamada(eq.sessao(pedro, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    for (const [papel, cpf] of [
      ['auditor', '86288366757'],
      ['logistica', '71428793860'],
      ['leitura', '15350946056'],
    ] as const) {
      const uid = eq.membro(`${papel}@teste.local`, papel, { cpf })
      expect(await chamada(eq.sessao(uid, 'aal2'))).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    const gestor = eq.membro('gestao@teste.local', 'gestao', { cpf: CPF_GESTAO })
    expect(await chamada(eq.sessao(gestor, 'aal1'))).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(eq.funcoesChamadas().filter((f) => f.startsWith('lgpd_'))).toEqual([])
    expect(eq.pedidosLgpd.find((p) => p.id === pedido.id)?.status).toBe('pendente')
  })

  test.each(SERVICOS)(
    '%s registra o acesso com o nome do serviço; sem o registro, tente_novamente',
    async (...args) => {
      const [rota, servico, entrada] = args
      const { token } = gestao()
      const pedido = eq.pedidoLgpd(titular(), 'exclusao')
      eq.controle.falharRegistroDeAcesso = true
      const chamada = (servico as Chamavel<Promise<{ ok: boolean }>>)(eq.deps, {
        entrada: entrada(pedido.protocolo),
        token,
        ctx: CTX,
      })
      expect(await chamada).toEqual({ ok: false, erro: 'tente_novamente' })
      expect(eq.funcoesChamadas().filter((f) => f.startsWith('lgpd_'))).toEqual([])
      eq.controle.falharRegistroDeAcesso = false
      await (servico as Chamavel<Promise<{ ok: boolean }>>)(eq.deps, {
        entrada: entrada(pedido.protocolo),
        token,
        ctx: CTX,
      })
      expect(eq.acessos.map((a) => a.rota)).toContain(rota)
    },
  )
})
