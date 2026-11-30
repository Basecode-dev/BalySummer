import { describe, expect, test } from 'vitest'
import { dublesDoCupom, excecaoSql, okSql, TOKEN } from '../cupom/dubles.fixture.ts'
import type { ArgsSql } from '../cupom/dubles.fixture.ts'
import { assinadorDublado } from '../moderacao/dubles.fixture.ts'
import type { UrlDeLeitura } from '../moderacao/fotos.ts'
import { formatarCnpj } from '../nfce/chave.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import type { Contexto } from '../nucleo/servico.ts'
import { CUPONS_VISTOS_POR_HORA, criarServicosDasLeituras, FUNCOES_SQL_DAS_LEITURAS } from './index.ts'

/**
 * S-23: a tela do cupom do participante (`leituras.cupom`, `cupom ver`). O banco (`receipt_for_owner`) devolve o
 * caminho da foto em uso só ao servidor: o serviço assina a URL de 60 s e descarta o caminho.
 */

const CTX: Contexto = { ip: criarIpConfiavel('203.0.113.7'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-z' }
const CNPJ = 'H17UGQ3PHUND84'
const FOTO = 'cccccccc-0000-4000-8000-000000000003'
const URL_ASSINADA =
  'https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/cupons/u/f.jpg?token=eyJhbGciOi.segredo.assinatura'

/** O que o participante nunca recebe, mesmo que o banco mande por engano (S-23: nada da equipe). */
const DA_EQUIPE = {
  risk_score: 70,
  risco: 70,
  signals: [{ codigo: 'foto_repetida', peso: 40 }],
  sinais: ['foto_repetida'],
  pagina: { obrigatoria: true, url: 'https://www.nfce.fazenda.sp.gov.br/consulta' },
  pagina_resultado: 'confere',
  reviewed_by: '00000000-0000-4000-8000-000000000009',
  claimed_by: '00000000-0000-4000-8000-000000000009',
  reservado_ate: '2026-10-26T10:30:00+00:00',
  participante: { nome: 'Fulana', cpf_enc: 'v1:a:b:c' },
  justificativa: 'gestão: a foto estava boa',
  motivo_interno: 'suspeita de montagem',
  chave: 'x'.repeat(44),
}
const PROIBIDAS = [...Object.keys(DA_EQUIPE), 'foto_caminho', 'caminho', 'path']

function chaves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(chaves)
  if (typeof valor !== 'object' || valor === null) return []
  return Object.entries(valor).flatMap(([chave, filho]) => [chave, ...chaves(filho)])
}

const caminhoDe = (args: ArgsSql) => `${String(args.p_user_id)}/${FOTO}.jpg`

/** O cupom como `receipt_for_owner` devolve (recusado), com o caminho da foto do próprio dono. */
function doBanco(args: ArgsSql, extra: Record<string, unknown> = {}) {
  const id = Number(args.p_id)
  return {
    id,
    protocolo: `C-${String(id)}`,
    status: 'reprovado',
    loja: 'FULANO 12345678909',
    cnpj: CNPJ,
    uf: 'SP',
    emissao: '10/2026',
    serie: '001',
    numero: '000000123',
    enviado_em: '2026-10-25T14:00:00.123456+00:00',
    decidido_em: '2026-10-26T10:00:00+00:00',
    pontos: 0,
    pontos_declarados: 9,
    pontos_aprovados: null,
    pontos_creditados: null,
    corrigido: false,
    itens: [{ sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, qtd_aprovada: null, pontos: 9 }],
    motivo: 'O cupom não foi aprovado na análise.',
    devolucao: null,
    pode_reenviar: false,
    pode_corrigir: false,
    foto_caminho: caminhoDe(args),
    ...DA_EQUIPE,
    ...extra,
  }
}

function montar(
  extra: Record<string, unknown> | ((args: ArgsSql) => Record<string, unknown>) = {},
  assinatura: UrlDeLeitura = { ok: true, url: URL_ASSINADA },
) {
  const dubles = dublesDoCupom({
    [FUNCOES_SQL_DAS_LEITURAS.cupom]: (args) => okSql(doBanco(args, typeof extra === 'function' ? extra(args) : extra)),
  })
  const { assinador, urlDeLeitura } = assinadorDublado(assinatura)
  const { cupom } = criarServicosDasLeituras({ fotos: assinador })
  const ver = (entrada: unknown, token: string | null = TOKEN) => cupom(dubles.deps, { entrada, token, ctx: CTX })
  return { ...dubles, urlDeLeitura, ver }
}

const registros = (falhou: ReturnType<typeof dublesDoCupom>['deps']['falhou']) =>
  falhou.mock.calls.map(([r]) => r.detalhe)

describe('leituras.cupom (S-23): o cupom do próprio participante, com a foto em uso', () => {
  test('recusado: a nota, as datas, os pontos, os itens, o motivo do aviso e a URL de 60 s da foto', async () => {
    const { ver, urlDeLeitura, usuario, rpc } = montar()
    const r = await ver({ protocolo: 'C-123' })
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 123,
        protocolo: 'C-123',
        status: 'reprovado',
        loja: 'FULANO',
        cnpj: formatarCnpj(CNPJ),
        uf: 'SP',
        emissao: '10/2026',
        serie: '001',
        numero: '000000123',
        enviado_em: '2026-10-25T14:00:00.123Z',
        decidido_em: '2026-10-26T10:00:00.000Z',
        pontos: 0,
        pontos_declarados: 9,
        pontos_aprovados: null,
        pontos_creditados: null,
        corrigido: false,
        itens: [
          { sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, qtd_aprovada: null, pontos: 9 },
        ],
        motivo: 'O cupom não foi aprovado na análise.',
        devolucao: null,
        pode_reenviar: false,
        pode_corrigir: false,
        correcao_equipe: null,
        foto_url: URL_ASSINADA,
      },
    })
    expect(rpc).toHaveBeenCalledWith('receipt_for_owner', expect.objectContaining({ p_id: 123, p_user_id: usuario }))
    expect(urlDeLeitura).toHaveBeenCalledExactlyOnceWith(`${usuario}/${FOTO}.jpg`)
  })

  test('o caminho da foto e os dados da equipe nunca saem', async () => {
    const { ver, usuario } = montar()
    const r = await ver({ protocolo: 'C-123' })
    expect(chaves(r).filter((c) => PROIBIDAS.includes(c))).toEqual([])
    expect(JSON.stringify(r)).not.toContain(`${usuario}/${FOTO}`)
    expect(JSON.stringify(r)).not.toContain('suspeita de montagem')
  })

  test('as etapas na ordem: sessão → limite por participante → registro de acesso → banco', async () => {
    const { ver, ordem, deps, usuario } = montar()
    await ver({ protocolo: 'C-123' })
    expect(ordem).toEqual(['sessao', 'limite', 'acesso:leituras.cupom', 'sql:receipt_for_owner'])
    expect(deps.consumirLimite).toHaveBeenCalledWith([
      { uso: 'cupom_ver', valor: usuario, maximo: CUPONS_VISTOS_POR_HORA, janela_s: 3600 },
    ])
  })

  test.each<[string, UrlDeLeitura]>([
    ['o arquivo não está no Storage', { ok: false, motivo: 'ausente' }],
    ['o Storage está fora', { ok: false, motivo: 'indisponivel' }],
  ])(
    'assinatura que falha (%s): o cupom sai, com foto_url nula, e fica registrado sem o caminho',
    async (_n, falha) => {
      const { ver, deps, usuario } = montar({}, falha)
      const r = await ver({ protocolo: 'C-123' })
      expect(r).toMatchObject({ ok: true, dados: { id: 123, foto_url: null } })
      expect(registros(deps.falhou)).toEqual([`foto ${falha.ok ? '' : falha.motivo} no Storage`])
      expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(usuario)
    },
  )

  test('sem foto em uso: foto_url nula, sem pedir assinatura', async () => {
    const { ver, urlDeLeitura } = montar({ foto_caminho: null })
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({ ok: true, dados: { foto_url: null } })
    expect(urlDeLeitura).not.toHaveBeenCalled()
  })

  test.each([
    ['de outra conta', () => ({ foto_caminho: `bbbbbbbb-0000-4000-8000-000000000002/${FOTO}.jpg` })],
    ['fora do formato', (args: ArgsSql) => ({ foto_caminho: `${String(args.p_user_id)}/../outra.jpg` })],
    ['de outro bucket', (args: ArgsSql) => ({ foto_caminho: `cupons-upload/${caminhoDe(args)}` })],
  ])('caminho %s: não assina, foto_url nula e registrado', async (_n, extra) => {
    const { ver, urlDeLeitura, deps } = montar(extra)
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({ ok: true, dados: { foto_url: null } })
    expect(urlDeLeitura).not.toHaveBeenCalled()
    expect(registros(deps.falhou)).toEqual(['caminho da foto fora do formato ou de outra conta'])
  })

  test.each([
    ['sem C-', '123'],
    ['C-0', 'C-0'],
    ['minúsculo', 'c-123'],
    ['com espaço', 'C-123 '],
    ['número', 123],
    ['16 dígitos', `C-${'1'.repeat(16)}`],
    ['injeção', 'C-12; drop'],
  ])('protocolo inválido (%s) → entrada_invalida, sem chamar o banco', async (_n, protocolo) => {
    const { ver, rpc } = montar()
    expect(await ver({ protocolo })).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('campo a mais (user_id, caminho) → entrada_invalida, sem chamar o banco', async () => {
    const { ver, rpc } = montar()
    for (const extra of [{ user_id: '00000000-0000-4000-8000-000000000001' }, { foto_caminho: 'u/f.jpg' }, {}]) {
      const entrada = Object.keys(extra).length === 0 ? {} : { protocolo: 'C-1', ...extra }
      expect(await ver(entrada)).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  test('cupom de outra pessoa ou inexistente (receipt_not_found) → cupom_nao_encontrado, a mesma resposta', async () => {
    const dubles = dublesDoCupom({ receipt_for_owner: excecaoSql('receipt_not_found', 'P0002') })
    const { cupom } = criarServicosDasLeituras({ fotos: assinadorDublado().assinador })
    expect(await cupom(dubles.deps, { entrada: { protocolo: 'C-9' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'cupom_nao_encontrado',
    })
  })

  test.each([
    ['PostgREST sem a função no cache', 'PGRST202'],
    ['Postgres sem a função', '42883'],
  ])('banco ainda sem a migração (%s) → cupom_nao_encontrado, registrado', async (_n, code) => {
    const dubles = dublesDoCupom({
      receipt_for_owner: excecaoSql('Could not find the function public.receipt_for_owner', code),
    })
    const { cupom } = criarServicosDasLeituras({ fotos: assinadorDublado().assinador })
    expect(await cupom(dubles.deps, { entrada: { protocolo: 'C-9' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'cupom_nao_encontrado',
    })
    expect(registros(dubles.deps.falhou)).toEqual([`sqlstate ${code}`])
  })

  test('sessão encerrada → sessao_encerrada; sem token → nao_autenticado, sem chamar o banco', async () => {
    const dubles = dublesDoCupom({ receipt_for_owner: excecaoSql('not_authenticated', '28000') })
    const { cupom } = criarServicosDasLeituras({ fotos: assinadorDublado().assinador })
    const entrada = { protocolo: 'C-9' }
    expect(await cupom(dubles.deps, { entrada, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
    const { ver, rpc } = montar()
    expect(await ver(entrada, null)).toEqual({ ok: false, erro: 'nao_autenticado' })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('limite estourado → limite_excedido, sem registro de acesso nem banco', async () => {
    const { ver, deps, rpc } = montar()
    deps.consumirLimite.mockResolvedValueOnce({ ok: false, erro: 'limite_excedido', aguarde_s: 600 })
    expect(await ver({ protocolo: 'C-123' })).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 600 })
    expect(deps.registrarAcesso).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  test('devolvido: a devolução com as datas e "Corrigir"; sem motivo de recusa nem reenvio', async () => {
    const { ver } = montar({
      status: 'devolvido',
      decidido_em: null,
      motivo: 'O cupom não foi aprovado na análise.',
      pode_reenviar: true,
      pode_corrigir: true,
      devolucao: {
        motivo: 'itens',
        texto: 'Os itens não conferem com o cupom.',
        devolvido_em: '2026-10-27T09:00:00+00:00',
        corrigido_em: null,
        ate: '2027-02-28T23:59:59-03:00',
      },
    })
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({
      ok: true,
      dados: {
        status: 'devolvido',
        decidido_em: null,
        motivo: null,
        pode_reenviar: false,
        pode_corrigir: true,
        devolucao: {
          motivo: 'itens',
          texto: 'Os itens não conferem com o cupom.',
          devolvido_em: '2026-10-27T09:00:00.000Z',
          corrigido_em: null,
          ate: '2027-03-01T02:59:59.000Z',
        },
      },
    })
  })

  test('corrigido e de novo em análise: a devolução fica, sem prazo nem "Corrigir"', async () => {
    const { ver } = montar({
      status: 'em_analise',
      decidido_em: null,
      pontos: 9,
      motivo: null,
      pode_corrigir: true,
      devolucao: {
        motivo: 'foto',
        texto: 'A foto não está legível.',
        devolvido_em: '2026-10-27T09:00:00+00:00',
        corrigido_em: '2026-10-28T09:00:00+00:00',
        ate: '2027-02-28T23:59:59-03:00',
      },
    })
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({
      ok: true,
      dados: {
        status: 'em_analise',
        pontos: 9,
        pode_corrigir: false,
        devolucao: { corrigido_em: '2026-10-28T09:00:00.000Z', ate: null },
      },
    })
  })

  test('aprovado: os pontos declarados, aprovados e creditados; nenhum motivo, mesmo que o banco mande', async () => {
    const { ver } = montar({
      status: 'aprovado',
      pontos: 9,
      pontos_aprovados: 9,
      pontos_creditados: 4,
      motivo: 'O cupom não foi aprovado na análise.',
      pode_reenviar: true,
    })
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({
      ok: true,
      dados: {
        status: 'aprovado',
        pontos: 9,
        pontos_declarados: 9,
        pontos_aprovados: 9,
        pontos_creditados: 4,
        motivo: null,
        pode_reenviar: false,
      },
    })
  })

  test('recusado com reenvio: "Enviar nova foto" e o motivo antigo, que mantém a instrução', async () => {
    const motivo = 'Foto ilegível: envie uma nova foto com o cupom inteiro.'
    const { ver } = montar({ motivo, pode_reenviar: true })
    expect(await ver({ protocolo: 'C-123' })).toMatchObject({ ok: true, dados: { motivo, pode_reenviar: true } })
  })

  test.each([
    [
      'outro cupom',
      (args: ArgsSql) => ({ id: Number(args.p_id) + 1, protocolo: `C-${String(Number(args.p_id) + 1)}` }),
    ],
    ['id de outro cupom, com o protocolo pedido', (args: ArgsSql) => ({ id: Number(args.p_id) + 1 })],
    ['protocolo de outro id', () => ({ protocolo: 'C-999' })],
    ['data que não é data', () => ({ enviado_em: 'ontem' })],
    ['decisão que não é data', () => ({ decidido_em: '2026-13-45T99:00:00+00:00' })],
    ['status desconhecido', () => ({ status: 'sumido' })],
    ['emissão fora do formato', () => ({ emissao: '2610' })],
  ])('resposta do banco fora do formato (%s) → erro_interno, sem assinar', async (_n, extra) => {
    const { ver, urlDeLeitura } = montar(extra)
    expect(await ver({ protocolo: 'C-123' })).toEqual({ ok: false, erro: 'erro_interno' })
    expect(urlDeLeitura).not.toHaveBeenCalled()
  })
})

describe('leituras.cupom: a correção dos pontos pela equipe (S-26)', () => {
  const CORRECAO = {
    pontos_antes: 30,
    pontos_depois: 60,
    em: '2026-11-30T15:00:00.123456+00:00',
    itens: [{ sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', qtd: 30, pontos: 60 }],
  }

  test('o aprovado corrigido: os itens e os pontos de antes e de depois, nunca quem corrigiu nem a justificativa', async () => {
    const { ver } = montar({
      status: 'aprovado',
      pontos: 60,
      pontos_aprovados: 60,
      pontos_creditados: 60,
      motivo: null,
      correcao_equipe: {
        ...CORRECAO,
        justificativa: 'gestão: declarou 2 L',
        por: { nome: 'Gestora G.', papel: 'gestao' },
        lancamento: 30,
      },
    })
    const r = await ver({ protocolo: 'C-123' })
    expect(r.ok && r.dados.correcao_equipe).toEqual({ ...CORRECAO, em: '2026-11-30T15:00:00.123Z' })
    expect(r.ok && r.dados.pontos).toBe(60)
    const texto = JSON.stringify(r)
    expect(texto).not.toContain('justificativa')
    expect(texto).not.toContain('Gestora')
    expect(texto).not.toContain('lancamento')
  })

  test('antes do aplicar (sem o campo) ou sem correção: nula', async () => {
    for (const extra of [{}, { correcao_equipe: null }]) {
      const r = await montar(extra).ver({ protocolo: 'C-123' })
      expect(r.ok && r.dados.correcao_equipe).toBeNull()
    }
  })

  test('correção com data que não é data ou fora da forma → erro_interno', async () => {
    for (const correcao of [
      { ...CORRECAO, em: 'ontem' },
      { ...CORRECAO, itens: [{ sku: 'x' }] },
    ]) {
      const r = await montar({ correcao_equipe: correcao }).ver({ protocolo: 'C-123' })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })
})
