import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { CODIGO_CERTO, contexto, CPF_LIVRE, entradaCriar, montarAmbiente, semEsperar } from './dubles.fixture.ts'
import type { Ambiente } from './dubles.fixture.ts'
import { avisos, conta } from './index.ts'

let amb: Ambiente
let token: string
let uid: string
const CTX = contexto()

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-25T10:00:05-03:00'))
  amb = montarAmbiente()
  const criado = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar(), ctx: CTX }))
  if (!criado.ok) throw new Error(criado.erro)
  const entrada = { token_cadastro: criado.dados.token_cadastro, codigo: CODIGO_CERTO }
  const confirmado = await semEsperar(conta.confirmar(amb.deps, { entrada, ctx: CTX }))
  if (!confirmado.ok) throw new Error(confirmado.erro)
  token = confirmado.dados.sessao.access_token
  uid = amb.usuarios.get('ana@teste.local')?.id ?? ''
})

afterEach(() => {
  vi.useRealTimers()
})

const chamar = <T>(
  servico: (d: Ambiente['deps'], c: { entrada: unknown; token: string; ctx: typeof CTX }) => T,
  entrada: unknown = {},
) => servico(amb.deps, { entrada, token, ctx: CTX })

describe('conta perfil (F1): decifra e mascara no servidor', () => {
  test('S01-11: sem CPF completo, celular completo, cifra, hash nem situação da conta', async () => {
    const r = await chamar(conta.perfil)
    expect(r).toEqual({
      ok: true,
      dados: {
        nome: 'Ana Teste Souza',
        cpf: '***.456.789-**',
        nascimento: '1990-05-20',
        email: 'ana@teste.local',
        celular: '(11) 9****-4821',
        email_confirmado: true,
        marketing: false,
        pedidos_lgpd: [],
      },
    })
    const texto = JSON.stringify(r)
    expect(texto).not.toContain(CPF_LIVRE)
    expect(texto).not.toContain('11987654821')
    expect(texto).not.toMatch(/v\d+:[A-Za-z0-9+/=]+:/)
    expect(texto).not.toMatch(/[0-9a-f]{64}/)
    expect(texto).not.toMatch(/situacao|sinaliz|bloque/)
  })

  test('S01-19: sem celular → celular nulo', async () => {
    const outro = montarAmbiente()
    const criado = await semEsperar(
      conta.criar(outro.deps, { entrada: entradaCriar({ celular: undefined }), ctx: CTX }),
    )
    if (!criado.ok) throw new Error(criado.erro)
    const entrada = { token_cadastro: criado.dados.token_cadastro, codigo: CODIGO_CERTO }
    const confirmado = await semEsperar(conta.confirmar(outro.deps, { entrada, ctx: CTX }))
    if (!confirmado.ok) throw new Error(confirmado.erro)
    const r = await conta.perfil(outro.deps, { entrada: {}, token: confirmado.dados.sessao.access_token, ctx: CTX })
    expect(r.ok && r.dados.celular).toBeNull()
  })

  test('S01-12: ligar e desligar o marketing gravam 2 linhas; repetir o valor não grava', async () => {
    const ligar = await chamar(conta.alterarMarketing, { marketing: true })
    expect(ligar).toEqual({ ok: true, dados: { marketing: true, registrado_em: expect.any(String) as string } })
    expect((await chamar(conta.alterarMarketing, { marketing: false })).ok).toBe(true)
    expect((await chamar(conta.alterarMarketing, { marketing: false })).ok).toBe(true)
    expect(amb.consentimentos.map((c) => c.concedido)).toEqual([true, false])
    const ipHash = amb.chamadasSql.find((c) => c.funcao === 'consent_set')?.args.p_ip_hash
    expect(ipHash).toBe(amb.sinais.hash('ip', CTX.ip))
  })
})

describe('conta pedir-lgpd (F3, F4): só registra', () => {
  test('S01-13: exclusão duas vezes → o mesmo protocolo, sem erro, 1 aviso; nada é exportado nem apagado', async () => {
    const primeiro = await chamar(conta.pedirLgpd, { tipo: 'exclusao' })
    const segundo = await chamar(conta.pedirLgpd, { tipo: 'exclusao' })
    expect(primeiro).toEqual({
      ok: true,
      dados: { protocolo: 'LGPD-000123', tipo: 'exclusao', status: 'pendente', prazo_ate: '2026-11-10T02:59:59.000Z' },
    })
    expect(segundo).toEqual(primeiro)
    expect(amb.avisos.filter((a) => a.tipo === 'lgpd_pedido')).toHaveLength(1)
    expect(amb.perfis.size).toBe(1)
    const perfil = await chamar(conta.perfil)
    expect(perfil.ok && perfil.dados.pedidos_lgpd).toEqual([
      {
        protocolo: 'LGPD-000123',
        tipo: 'exclusao',
        status: 'pendente',
        em: expect.any(String) as string,
        prazo_ate: expect.any(String) as string,
      },
    ])
  })

  test('tipo fora da lista → entrada_invalida', async () => {
    expect(await chamar(conta.pedirLgpd, { tipo: 'portabilidade' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})

describe('conta resumo (A1) e avisos (A2, A3)', () => {
  test('resumo (A1): nome, iniciais, saldo, em análise, não lidas, totais e termos pendentes', async () => {
    amb.avisar(uid, 'conta')
    amb.termosPendentes.add(uid)
    expect(await chamar(conta.resumo)).toEqual({
      ok: true,
      dados: {
        primeiro_nome: 'Ana',
        iniciais: 'AS',
        disponivel: 0,
        em_analise: 0,
        nao_lidas: 1,
        total_cupons: 0,
        total_resgates: 0,
        termos_pendentes: true,
      },
    })
  })

  test('aceitar termos (F5): grava o aceite com o HMAC do IP e o resumo deixa de pedir', async () => {
    amb.termosPendentes.add(uid)
    expect(await chamar(conta.aceitarTermos, { aceite_termos: true })).toEqual({
      ok: true,
      dados: { termos_pendentes: false },
    })
    const chamada = amb.chamadasSql.find((c) => c.funcao === 'accept_terms')
    expect(chamada?.args.p_ip_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(chamada?.args)).not.toContain(CTX.ip)
    const r = await chamar(conta.resumo)
    expect(r.ok && r.dados.termos_pendentes).toBe(false)
    expect(await chamar(conta.aceitarTermos, { aceite_termos: false })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })

  test('S01-14: 45 avisos → páginas de 20 + 20 + 5, sem repetição; marcar-lidas não marca o que chegou depois', async () => {
    for (let i = 0; i < 45; i++) amb.avisar(uid, 'conta', `Aviso ${String(i)}`)
    const vistos: number[] = []
    let cursor: string | null = null
    const tamanhos: number[] = []
    do {
      const r: Awaited<ReturnType<typeof avisos.listar>> = await chamar(
        avisos.listar,
        cursor === null ? {} : { cursor },
      )
      if (!r.ok) throw new Error(r.erro)
      tamanhos.push(r.dados.itens.length)
      vistos.push(...r.dados.itens.map((a) => a.id))
      cursor = r.dados.proximo_cursor
    } while (cursor !== null && tamanhos.length < 5)
    expect(tamanhos.slice(0, 3)).toEqual([20, 20, 5])
    expect(new Set(vistos).size).toBe(45)

    const maior = Math.max(...vistos)
    amb.avisar(uid, 'conta', 'Chegou depois')
    expect(await chamar(avisos.marcarLidas, { ate_id: maior })).toEqual({ ok: true, dados: { marcadas: 45 } })
    const depois = await chamar(avisos.listar, { limite: 1 })
    expect(depois.ok && depois.dados.itens[0]).toMatchObject({ titulo: 'Chegou depois', lida: false })
    expect(depois.ok && depois.dados.nao_lidas).toBe(1)
  })

  test('S-16: o aviso traz o link (só https://); sem a chave (banco antigo) ou fora do formato, nulo', async () => {
    amb.avisar(
      uid,
      'resgate_enviado',
      'Seu brinde foi enviado',
      'BALY-2026-000001 · BR1',
      'https://rastreio.exemplo.com/?o=BR1',
    )
    amb.avisar(uid, 'conta', 'Sem link')
    amb.avisar(uid, 'resgate_rastreio', 'Rastreio do seu brinde atualizado', 'x', 'javascript:alert(1)')
    const r = await chamar(avisos.listar, { limite: 3 })
    expect(r.ok && r.dados.itens.map((a) => a.link)).toEqual([null, null, 'https://rastreio.exemplo.com/?o=BR1'])
  })

  test('S-23: o aviso de recusa traz o protocolo do cupom ("Ver mais"); os outros avisos, nulo', async () => {
    amb.avisar(uid, 'cupom_reprovado', 'Cupom reprovado', 'O cupom C-12 não foi aprovado na análise.', null, 'C-12')
    amb.avisar(uid, 'conta', 'Sem cupom', 'x', null, null)
    const r = await chamar(avisos.listar, { limite: 2 })
    expect(r.ok && r.dados.itens.map((a) => [a.tipo, a.cupom])).toEqual([
      ['conta', null],
      ['cupom_reprovado', 'C-12'],
    ])
  })

  test('S-23: sem a chave (banco antes do `aplicar`) ou fora do formato, cupom nulo (o sino nunca abre um link ruim)', async () => {
    amb.avisar(uid, 'cupom_reprovado', 'Cupom reprovado', 'O cupom não foi aprovado na análise.')
    for (const ruim of ['12', 'C-0', 'C-12/../admin', '/app/historico', `C-${'1'.repeat(16)}`, 'https://x.com/C-1']) {
      amb.avisar(uid, 'cupom_reprovado', 'Cupom reprovado', 'x', null, ruim)
    }
    const r = await chamar(avisos.listar, { limite: 7 })
    expect(r.ok && r.dados.itens.map((a) => a.cupom)).toEqual([null, null, null, null, null, null, null])
  })

  test('cursor adulterado ou limite fora da faixa → entrada_invalida', async () => {
    expect(await chamar(avisos.listar, { cursor: 'nao-e-um-cursor!' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(await chamar(avisos.listar, { cursor: Buffer.from('-5').toString('base64url') })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
    expect(await chamar(avisos.listar, { limite: 51 })).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(await chamar(avisos.marcarLidas, { ate_id: 0 })).toMatchObject({ ok: false, erro: 'entrada_invalida' })
  })

  test('sessão de outra pessoa não alcança estes dados: o banco recebe só p_user_id da sessão verificada', async () => {
    await chamar(avisos.listar, { limite: 5 })
    const args = amb.chamadasSql.find((c) => c.funcao === 'notifications_list')?.args
    expect(args).toMatchObject({ p_user_id: uid, p_antes_de: null, p_limite: 5 })
  })
})
