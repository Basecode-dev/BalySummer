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
  test('S01-11: sem CPF completo, celular completo, cifra, hash nem situaÃ§Ã£o da conta', async () => {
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

  test('S01-19: sem celular â†’ celular nulo', async () => {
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

  test('S01-12: ligar e desligar o marketing gravam 2 linhas; repetir o valor nÃ£o grava', async () => {
    const ligar = await chamar(conta.alterarMarketing, { marketing: true })
    expect(ligar).toEqual({ ok: true, dados: { marketing: true, registrado_em: expect.any(String) as string } })
    expect((await chamar(conta.alterarMarketing, { marketing: false })).ok).toBe(true)
    expect((await chamar(conta.alterarMarketing, { marketing: false })).ok).toBe(true)
    expect(amb.consentimentos.map((c) => c.concedido)).toEqual([true, false])
    const ipHash = amb.chamadasSql.find((c) => c.funcao === 'consent_set')?.args.p_ip_hash
    expect(ipHash).toBe(amb.sinais.hash('ip', CTX.ip))
  })
})

describe('conta pedir-lgpd (F3, F4): sÃ³ registra', () => {
  test('S01-13: exclusÃ£o duas vezes â†’ o mesmo protocolo, sem erro, 1 aviso; nada Ã© exportado nem apagado', async () => {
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

  test('tipo fora da lista â†’ entrada_invalida', async () => {
    expect(await chamar(conta.pedirLgpd, { tipo: 'portabilidade' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})

describe('conta resumo (A1) e avisos (A2, A3)', () => {
  test('resumo: primeiro nome, iniciais, saldo disponÃ­vel e nÃ£o lidas', async () => {
    amb.avisar(uid, 'conta')
    expect(await chamar(conta.resumo)).toEqual({
      ok: true,
      dados: { primeiro_nome: 'Ana', iniciais: 'AS', disponivel: 0, nao_lidas: 1 },
    })
  })

  test('S01-14: 45 avisos â†’ pÃ¡ginas de 20 + 20 + 5, sem repetiÃ§Ã£o; marcar-lidas nÃ£o marca o que chegou depois', async () => {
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

  test('cursor adulterado ou limite fora da faixa â†’ entrada_invalida', async () => {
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

  test('sessÃ£o de outra pessoa nÃ£o alcanÃ§a estes dados: o banco recebe sÃ³ p_user_id da sessÃ£o verificada', async () => {
    await chamar(avisos.listar, { limite: 5 })
    const args = amb.chamadasSql.find((c) => c.funcao === 'notifications_list')?.args
    expect(args).toMatchObject({ p_user_id: uid, p_antes_de: null, p_limite: 5 })
  })
})
