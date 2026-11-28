import { describe, expect, test, vi } from 'vitest'
import { argsDe, dublesDoCupom, excecaoSql, okSql, TOKEN } from '../cupom/dubles.fixture.ts'
import { verCupom } from '../cupom/index.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { gerarChave } from '../nfce/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import type { Contexto, Dependencias } from '../nucleo/servico.ts'
import { decodificarCursor } from './cursor.ts'
import { cartela, criarLeiturasPublicas, historicoCupons, historicoResgates, premiosLogado } from './index.ts'
import type { LeitorPublico } from './index.ts'

const CTX: Contexto = { ip: criarIpConfiavel('203.0.113.7'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-z' }
/** brindes_especificacao: o projeto dos dublês e uma foto de brinde no formato do banco. */
const PROJETO = 'https://abcdefghij0123456789.supabase.co'
const FOTO_DO_PREMIO = '1/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg'
const CNPJ = 'H17UGQ3PHUND84'
const CHAVE = gerarChave({ cnpj: CNPJ })

/** O que o participante nunca recebe (contrato §4, regra 7; §4.4 e §4.5), mesmo que o banco mande por engano. */
const INTERNOS = {
  risk_score: 70,
  signals: [{ codigo: 'foto_repetida', peso: 40 }],
  sinais: ['foto_repetida'],
  pagina_obrigatoria: true,
  pagina_motivos: ['amostra'],
  sinaliza_conta: true,
  conta_sinalizada: true,
  situacao: 'sinalizado',
  endereco_enc: 'v1:a:b:c',
  endereco_hash: 'f'.repeat(64),
  idempotency_key: '00000000-0000-4000-8000-000000000000',
  cancelado_motivo: 'conferência: notas divergentes',
  user_id: '00000000-0000-4000-8000-000000000001',
  device_hash: 'e'.repeat(64),
}
const PROIBIDAS = Object.keys(INTERNOS)

/** Todas as chaves de um valor, em qualquer profundidade. */
function chaves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(chaves)
  if (typeof valor !== 'object' || valor === null) return []
  return Object.entries(valor).flatMap(([chave, filho]) => [chave, ...chaves(filho)])
}

function semInternos(valor: unknown) {
  expect(chaves(valor).filter((c) => PROIBIDAS.includes(c))).toEqual([])
}

// ── Respostas do banco (assinaturas assumidas da migração 3; ver leituras/sql.ts) ──────────────────────────────

function cupomDoBanco(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    loja: null,
    cnpj: CNPJ,
    uf: 'SP',
    emitido_aamm: '2610',
    enviado_em: '2026-10-25T14:00:00.123456+00:00',
    status: 'em_analise',
    pontos: 14,
    corrigido: false,
    itens: [{ sku: 'trad', nome: 'Baly Tradicional', embalagem: '2 L', qtd: 2, qtd_aprovada: null }],
    chave: CHAVE,
    motivo: null,
    pode_reenviar: false,
    prazo_ate: '2026-10-27T14:00:00.123456+00:00',
    ...INTERNOS,
    ...extra,
  }
}

const CHAVES_DO_ITEM_DE_CUPOM = [
  'chave',
  'cnpj',
  'corrigido',
  'devolucao',
  'emissao',
  'enviado_em',
  'id',
  'itens',
  'loja',
  'motivo',
  'pode_corrigir',
  'pode_reenviar',
  'pontos',
  'prazo_ate',
  'protocolo',
  'qtd_total',
  'status',
  'uf',
  'ver_mais',
]

/** S-09: a faixa como `private.faixas_do_participante` devolve (com campos internos que nunca podem sair). */
function faixaDoBanco(id: number, faixa: number, brinde: Record<string, unknown> | null = null) {
  return {
    id,
    nome: `Faixa ${String(faixa)}`,
    modelo: 'Ioiô Baly',
    faixa_pontos: faixa,
    descricao: null,
    imagem_path: null,
    atingida: true,
    brinde,
    ...INTERNOS,
  }
}

// resgate_confirmado: o brinde confirmado pelo participante (id para a tela de resgate, confirmação e prazo dela).
const BRINDE_DO_BANCO = {
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'solicitado',
  confirmado_em: '2026-10-26T14:00:00.5+00:00',
  prazo_postagem_ate: '2026-11-25T14:00:00.5+00:00',
}

const CARTELA_DO_BANCO = {
  acumulado: 150,
  teto: 200,
  pontos_perdidos: 0,
  em_analise: 14,
  faixas: [
    faixaDoBanco(1, 30, BRINDE_DO_BANCO),
    { ...faixaDoBanco(2, 200), atingida: false, estado: 'esgotado', disponivel: 0 },
  ],
  proxima_faixa: { id: 2, nome: 'Faixa 200', faixa_pontos: 200, faltam: 50, ...INTERNOS },
  atividade: [
    {
      tipo: 'cupom',
      status: 'aprovado',
      loja: 'FULANO 12345678909',
      cnpj: CNPJ,
      em: '2026-10-25T14:00:00.5+00:00',
      pontos: 14,
    },
    { tipo: 'cupom', status: 'em_analise', loja: null, cnpj: CNPJ, em: '2026-10-24T10:00:00+00:00', pontos: 6 },
    { tipo: 'cupom', status: 'reprovado', loja: null, cnpj: CNPJ, em: '2026-10-23T10:00:00+00:00', pontos: 0 },
    { tipo: 'brinde', status: 'disponivel', nome: 'Faixa 30', em: '2026-10-22T10:00:00+00:00', pontos: 0 },
  ],
  ...INTERNOS,
}

function resgateDoBanco(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    protocolo: `BALY-2026-${String(id).padStart(6, '0')}`,
    origem: 'faixa',
    premio: { nome: 'Copo Baly', modelo: 'Copo 500 ml', imagem_path: null },
    faixa_pontos: 30,
    confirmado_em: '2026-10-25T14:00:00.123456+00:00',
    prazo_postagem_ate: '2026-11-24T14:00:00.123456+00:00',
    em: '2026-10-25T14:00:00.123456+00:00',
    status: 'enviado',
    eventos: [
      { status: 'solicitado', em: '2026-10-25T14:00:00.123456+00:00' },
      { status: 'aprovado', em: '2026-10-25T15:00:00+00:00' },
      { status: 'separado', em: '2026-10-25T16:00:00+00:00' },
      { status: 'enviado', em: '2026-10-25T17:00:00+00:00' },
    ],
    rastreio: 'BR123456789',
    ...INTERNOS,
    ...extra,
  }
}

const SESSAO_ENCERRADA = excecaoSql('not_authenticated', '28000')

describe('S05-01 leituras públicas (chave publicável, sem sessão)', () => {
  function leitor(respostas: Partial<Record<keyof LeitorPublico, RespostaSql>> = {}) {
    return {
      produtosAtivos: vi.fn(() =>
        Promise.resolve(
          respostas.produtosAtivos ??
            okSql([
              {
                sku: 'trad',
                nome: 'Baly Tradicional',
                embalagem: '2 L',
                pontos: 2,
                acelerador: false,
                ativo: true,
                ordem: 1,
                qtd_alerta: 12,
              },
              {
                sku: 'kids',
                nome: 'Baly Kids',
                embalagem: '200 ml',
                pontos: 1,
                acelerador: true,
                ativo: false,
                ordem: 2,
              },
            ]),
        ),
      ),
      premiosAtivos: vi.fn(() =>
        Promise.resolve(
          respostas.premiosAtivos ??
            okSql([
              {
                id: 1,
                nome: 'Boné',
                modelo: 'Boné aba curva',
                faixa_pontos: 100,
                ativo: true,
                descricao: '01 boné Baly\n+ 01 adesivo',
                imagem_path: FOTO_DO_PREMIO,
                estado: 'ultimas_unidades',
                disponivel: 3,
                estoque_total: 40,
                reservado: 37,
                valor_mercado: 50,
              },
              {
                id: 2,
                nome: 'Mochila',
                modelo: 'Mochila 20 L',
                faixa_pontos: 300,
                ativo: false,
                descricao: null,
                imagem_path: null,
                estado: 'disponivel',
              },
            ]),
        ),
      ),
      regrasPublicas: vi.fn(() =>
        Promise.resolve(
          respostas.regrasPublicas ??
            okSql({
              max_pontos_cupom: null,
              max_cupons_dia: 5,
              max_fotos_cupom: 1,
              foto_max_bytes: 3_145_728,
              prazo_analise_h: 48,
              compras_inicio: '2026-10-01',
              compras_fim: '2027-02-28',
              cadastro_fim: '2027-02-28T23:59:59-03:00',
              max_pontos_cpf: 200,
              modelos_aceitos: ['nfce', 'nfe'],
              idade_minima: 18,
              suporte_url: null,
              termos: { regulamento: '2026-10-01', privacidade: '2026-10-01' },
              captcha_ativo: true,
              modo_instabilidade: false,
              sinais_pesos: { foto_repetida: 40 },
              amostra_pagina_chance: 0.05,
            }),
        ),
      ),
      urlDaImagem: (caminho: string) => urlPublicaDaImagemDoPremio(PROJETO, caminho),
    } satisfies LeitorPublico
  }

  test('catalogo: só ativos, exatamente os campos do contrato (sem qtd_alerta)', async () => {
    const { deps } = dublesDoCupom()
    const r = await criarLeiturasPublicas(leitor()).catalogo(deps, { entrada: {}, ctx: CTX })
    expect(r).toEqual({
      ok: true,
      dados: [
        {
          sku: 'trad',
          nome: 'Baly Tradicional',
          embalagem: '2 L',
          pontos: 2,
          acelerador: false,
          imagem_url: null,
          ordem: 1,
        },
      ],
    })
  })

  test('premios listar sem login (S-09): as faixas ativas, sem estado nem quantidade de estoque', async () => {
    const { deps } = dublesDoCupom()
    const r = await criarLeiturasPublicas(leitor()).premios(deps, { entrada: {}, ctx: CTX })
    expect(r).toEqual({
      ok: true,
      dados: [
        {
          id: 1,
          nome: 'Boné',
          modelo: 'Boné aba curva',
          faixa_pontos: 100,
          descricao: '01 boné Baly\n+ 01 adesivo',
          imagem_url: `${PROJETO}/storage/v1/object/public/premios/${FOTO_DO_PREMIO}`,
        },
      ],
    })
    expect(JSON.stringify(r)).not.toMatch(/estado|disponivel|estoque|esgotado|ultimas|imagem_path/)
  })

  test('brindes_especificacao: sem o montador de URL ou com caminho fora do formato, o prêmio sai sem foto', async () => {
    const { deps } = dublesDoCupom()
    const completo = leitor()
    const semUrl: LeitorPublico = {
      produtosAtivos: completo.produtosAtivos,
      premiosAtivos: completo.premiosAtivos,
      regrasPublicas: completo.regrasPublicas,
    }
    const r = await criarLeiturasPublicas(semUrl).premios(deps, { entrada: {}, ctx: CTX })
    expect(r.ok && r.dados[0]?.imagem_url).toBeNull()
    const fora = leitor({
      premiosAtivos: okSql([
        {
          id: 1,
          nome: 'Boné',
          modelo: 'Boné',
          faixa_pontos: 100,
          ativo: true,
          descricao: null,
          imagem_path: '../x.jpg',
        },
      ]),
    })
    const r2 = await criarLeiturasPublicas(fora).premios(deps, { entrada: {}, ctx: CTX })
    expect(r2).toEqual({
      ok: true,
      dados: [{ id: 1, nome: 'Boné', modelo: 'Boné', faixa_pontos: 100, descricao: null, imagem_url: null }],
    })
    // Banco ainda sem a migração (o leitor real relê com as colunas de antes): sem descrição nem foto, sem erro.
    const antigo = leitor({
      premiosAtivos: okSql([{ id: 1, nome: 'Boné', modelo: 'Boné', faixa_pontos: 100, ativo: true }]),
    })
    expect(await criarLeiturasPublicas(antigo).premios(deps, { entrada: {}, ctx: CTX })).toEqual(r2)
  })

  test('brindes_especificacao: regras aceitam o canal https:// ou mailto: e recusam qualquer outro esquema', async () => {
    const { deps } = dublesDoCupom()
    const base = {
      max_pontos_cupom: null,
      max_cupons_dia: 5,
      max_fotos_cupom: 1,
      foto_max_bytes: 3_145_728,
      prazo_analise_h: 48,
      compras_inicio: '2026-11-05',
      compras_fim: '2027-02-28',
      cadastro_fim: '2027-02-28T23:59:59-03:00',
      max_pontos_cpf: 200,
      modelos_aceitos: ['nfce', 'nfe'],
      idade_minima: 18,
      termos: { regulamento: '2026-11-05', privacidade: '1.0' },
    }
    for (const canal of ['https://wa.me/5548999999999', 'mailto:atendimento@baly.com.br']) {
      const leituras = criarLeiturasPublicas(leitor({ regrasPublicas: okSql({ ...base, suporte_url: canal }) }))
      expect(await leituras.regras(deps, { entrada: {}, ctx: CTX })).toMatchObject({
        ok: true,
        dados: { suporte_url: canal },
      })
    }
    // Fora da regra (o banco já barra): o canal sai nulo e o link some, sem derrubar as outras regras do site.
    for (const canal of ['javascript:alert(1)', 'http://wa.me/55', 'data:text/html,x', 'https://a@b.com']) {
      const leituras = criarLeiturasPublicas(leitor({ regrasPublicas: okSql({ ...base, suporte_url: canal }) }))
      expect(await leituras.regras(deps, { entrada: {}, ctx: CTX })).toMatchObject({
        ok: true,
        dados: { suporte_url: null, max_pontos_cpf: 200 },
      })
    }
  })

  test('regras: só as chaves da lista fechada (nada de risco, amostra, CAPTCHA ou instabilidade)', async () => {
    const { deps } = dublesDoCupom()
    const r = await criarLeiturasPublicas(leitor()).regras(deps, { entrada: {}, ctx: CTX })
    expect(r.ok).toBe(true)
    expect(Object.keys(r.ok ? r.dados : {}).sort()).toEqual(
      [
        'cadastro_fim',
        'compras_fim',
        'compras_inicio',
        'foto_max_bytes',
        'idade_minima',
        'max_cupons_dia',
        'max_fotos_cupom',
        'max_pontos_cpf',
        'max_pontos_cupom',
        'modelos_aceitos',
        'prazo_analise_h',
        'suporte_url',
        'termos',
      ].sort(),
    )
  })

  test('S-09: regras trazem o fim do cadastro (UTC, contrato §1.1), o teto por CPF e os modelos aceitos', async () => {
    const { deps } = dublesDoCupom()
    const r = await criarLeiturasPublicas(leitor()).regras(deps, { entrada: {}, ctx: CTX })
    expect(r).toMatchObject({
      ok: true,
      dados: {
        compras_inicio: '2026-10-01',
        cadastro_fim: '2027-03-01T02:59:59.000Z',
        max_pontos_cpf: 200,
        modelos_aceitos: ['nfce', 'nfe'],
      },
    })
  })

  test('S-09: fim do cadastro sem fuso, modelo desconhecido ou teto inválido → erro_interno', async () => {
    const { deps } = dublesDoCupom()
    const base = {
      max_pontos_cupom: null,
      max_cupons_dia: 5,
      max_fotos_cupom: 1,
      foto_max_bytes: 3_145_728,
      prazo_analise_h: 48,
      compras_inicio: '2026-11-05',
      compras_fim: '2027-02-28',
      cadastro_fim: '2027-02-28T23:59:59-03:00',
      max_pontos_cpf: 200,
      modelos_aceitos: ['nfce', 'nfe'],
      idade_minima: 18,
      suporte_url: null,
      termos: { regulamento: '2026-11-05', privacidade: '1.0' },
    }
    for (const ruim of [
      { cadastro_fim: '2027-02-28 23:59:59' },
      { cadastro_fim: null },
      { modelos_aceitos: ['nfce', 'cfe'] },
      { max_pontos_cpf: 0 },
    ]) {
      const leituras = criarLeiturasPublicas(leitor({ regrasPublicas: okSql({ ...base, ...ruim }) }))
      expect(await leituras.regras(deps, { entrada: {}, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
    }
    const boa = criarLeiturasPublicas(leitor({ regrasPublicas: okSql(base) }))
    expect(await boa.regras(deps, { entrada: {}, ctx: CTX })).toMatchObject({ ok: true })
  })

  test('falha da API ou resposta fora do formato → erro_interno (a página pública mantém a última versão)', async () => {
    const { deps } = dublesDoCupom()
    const comErro = criarLeiturasPublicas(leitor({ produtosAtivos: excecaoSql('falhou', '500') }))
    expect(await comErro.catalogo(deps, { entrada: {}, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
    const estranho = criarLeiturasPublicas(leitor({ regrasPublicas: okSql({ max_cupons_dia: 'cinco' }) }))
    expect(await estranho.regras(deps, { entrada: {}, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
    expect(await comErro.catalogo(deps, { entrada: { user_id: 'x' }, ctx: CTX })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})

describe('S05-02 premios listar logado (S-09: as faixas do participante)', () => {
  test('função service_role com a sessão; atingida e o brinde de cada faixa; nunca o estoque', async () => {
    const { deps, rpc, usuario, sessao } = dublesDoCupom({
      premios_logado: okSql([
        faixaDoBanco(1, 30, BRINDE_DO_BANCO),
        { ...faixaDoBanco(2, 45), atingida: false, estado: 'esgotado', disponivel: 0 },
      ]),
    })
    const r = await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toEqual({
      ok: true,
      dados: [
        {
          id: 1,
          nome: 'Faixa 30',
          modelo: 'Ioiô Baly',
          faixa_pontos: 30,
          descricao: null,
          imagem_url: null,
          atingida: true,
          brinde: {
            id: 41,
            protocolo: 'BALY-2026-000041',
            status: 'solicitado',
            confirmado_em: '2026-10-26T14:00:00.500Z',
            prazo_postagem_ate: '2026-11-25T14:00:00.500Z',
            correcao: null,
          },
        },
        {
          id: 2,
          nome: 'Faixa 45',
          modelo: 'Ioiô Baly',
          faixa_pontos: 45,
          descricao: null,
          imagem_url: null,
          atingida: false,
          brinde: null,
        },
      ],
    })
    expect(argsDe(rpc, 'premios_logado')).toEqual({ p_user_id: usuario, p_session_id: sessao })
    expect(JSON.stringify(r)).not.toMatch(/estado|disponivel|esgotado/)
    semInternos(r)
  })

  test('prazo do brinde que não é data → erro_interno (nada inventado)', async () => {
    const { deps } = dublesDoCupom({
      premios_logado: okSql([faixaDoBanco(1, 30, { ...BRINDE_DO_BANCO, prazo_postagem_ate: 'amanhã' })]),
    })
    expect(await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })

  test('resgate_confirmado: brinde disponível com o id para confirmar, sem confirmação nem prazo', async () => {
    const disponivel = {
      id: 42,
      protocolo: 'BALY-2026-000042',
      status: 'disponivel',
      confirmado_em: null,
      prazo_postagem_ate: null,
    }
    const { deps } = dublesDoCupom({ premios_logado: okSql([faixaDoBanco(1, 30, disponivel)]) })
    const r = await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({ ok: true, dados: [{ brinde: disponivel }] })
  })

  test('auditoria_resgates: o brinde devolvido traz o que corrigir; sem devolução, nulo', async () => {
    const devolvido = {
      id: 44,
      protocolo: 'BALY-2026-000044',
      status: 'disponivel',
      confirmado_em: null,
      prazo_postagem_ate: null,
      correcao: 'O CEP não bate com a cidade.',
    }
    const { deps } = dublesDoCupom({ premios_logado: okSql([faixaDoBanco(1, 30, devolvido)]) })
    expect(await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toMatchObject({
      ok: true,
      dados: [{ brinde: { status: 'disponivel', correcao: 'O CEP não bate com a cidade.' } }],
    })
  })

  test('banco ainda sem a resgate_confirmado (sem id nem confirmação): nulos, nada inventado', async () => {
    const antigo = {
      protocolo: 'BALY-2026-000043',
      status: 'solicitado',
      prazo_postagem_ate: '2026-11-25T14:00:00+00:00',
    }
    const { deps } = dublesDoCupom({ premios_logado: okSql([faixaDoBanco(1, 30, antigo)]) })
    expect(await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toMatchObject({
      ok: true,
      dados: [{ brinde: { id: null, confirmado_em: null, status: 'solicitado' } }],
    })
  })
})

describe('S05-03 cartela (S-09: faixas, teto e brindes)', () => {
  test('acumulado, teto, perdidos, em análise, faixas com o brinde, próxima faixa e atividade com rótulo', async () => {
    const { deps, rpc, usuario, sessao } = dublesDoCupom({ cartela: okSql(CARTELA_DO_BANCO) })
    const r = await cartela(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toEqual({
      ok: true,
      dados: {
        acumulado: 150,
        teto: 200,
        pontos_perdidos: 0,
        em_analise: 14,
        faixas: [
          {
            id: 1,
            nome: 'Faixa 30',
            modelo: 'Ioiô Baly',
            faixa_pontos: 30,
            descricao: null,
            imagem_url: null,
            atingida: true,
            brinde: {
              id: 41,
              protocolo: 'BALY-2026-000041',
              status: 'solicitado',
              confirmado_em: '2026-10-26T14:00:00.500Z',
              prazo_postagem_ate: '2026-11-25T14:00:00.500Z',
              correcao: null,
            },
          },
          {
            id: 2,
            nome: 'Faixa 200',
            modelo: 'Ioiô Baly',
            faixa_pontos: 200,
            descricao: null,
            imagem_url: null,
            atingida: false,
            brinde: null,
          },
        ],
        proxima_faixa: { id: 2, nome: 'Faixa 200', faixa_pontos: 200, faltam: 50 },
        atividade: [
          { tipo: 'cupom', status: 'aprovado', rotulo: 'FULANO', em: '2026-10-25T14:00:00.500Z', pontos: 14 },
          {
            tipo: 'cupom',
            status: 'em_analise',
            rotulo: 'H1.7UG.Q3P/HUND-84',
            em: '2026-10-24T10:00:00.000Z',
            pontos: 6,
          },
          {
            tipo: 'cupom',
            status: 'reprovado',
            rotulo: 'H1.7UG.Q3P/HUND-84',
            em: '2026-10-23T10:00:00.000Z',
            pontos: 0,
          },
          {
            tipo: 'brinde',
            status: 'disponivel',
            rotulo: 'Faixa 30',
            em: '2026-10-22T10:00:00.000Z',
            pontos: 0,
          },
        ],
      },
    })
    expect(argsDe(rpc, 'cartela')).toEqual({ p_user_id: usuario, p_session_id: sessao })
    // Nenhum campo de estoque nem de saldo (`disponivel` também é status do brinde desde a resgate_confirmado: só a
    // chave conta).
    expect(JSON.stringify(r)).not.toMatch(/"(disponivel|usados|saldo|estado)":|esgotado/)
    semInternos(r)
  })

  test('brindes_especificacao: a faixa traz a descrição e a URL pública da foto (o caminho não sai)', async () => {
    const comFoto = {
      ...CARTELA_DO_BANCO,
      faixas: [{ ...faixaDoBanco(1, 30), descricao: '01 ioiô Baly', imagem_path: FOTO_DO_PREMIO }],
    }
    const { deps } = dublesDoCupom({ cartela: okSql(comFoto), premios_logado: okSql(comFoto.faixas) })
    const esperado = {
      descricao: '01 ioiô Baly',
      imagem_url: `${PROJETO}/storage/v1/object/public/premios/${FOTO_DO_PREMIO}`,
    }
    const r = await cartela(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r.ok && r.dados.faixas[0]).toMatchObject(esperado)
    const p = await premiosLogado(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(p.ok && p.dados[0]).toMatchObject(esperado)
    expect(JSON.stringify([r, p])).not.toMatch(/imagem_path/)
    // Sem o montador de URL (adaptador sem a dependência), a foto some e nada falha.
    const semUrl: Dependencias = Object.fromEntries(
      Object.entries(deps).filter(([nome]) => nome !== 'urlDaImagemDoPremio'),
    ) as unknown as Dependencias
    expect(semUrl.urlDaImagemDoPremio).toBeUndefined()
    // Banco ainda sem a migração (o código sobe antes do db push): sem as chaves, a faixa sai sem descrição e foto.
    const faixaAntiga = Object.fromEntries(
      Object.entries(faixaDoBanco(2, 45)).filter(([chave]) => chave !== 'descricao' && chave !== 'imagem_path'),
    )
    const antigo = dublesDoCupom({ cartela: okSql({ ...CARTELA_DO_BANCO, faixas: [faixaAntiga] }) })
    expect(await cartela(antigo.deps, { entrada: {}, token: TOKEN, ctx: CTX })).toMatchObject({
      ok: true,
      dados: { faixas: [{ id: 2, descricao: null, imagem_url: null }] },
    })
    expect(await cartela(semUrl, { entrada: {}, token: TOKEN, ctx: CTX })).toMatchObject({
      ok: true,
      dados: { faixas: [{ descricao: '01 ioiô Baly', imagem_url: null }] },
    })
  })

  test('no teto: sem próxima faixa, com os pontos perdidos; sem atividade', async () => {
    const noTeto = { ...CARTELA_DO_BANCO, acumulado: 200, pontos_perdidos: 6, proxima_faixa: null, atividade: [] }
    const { deps } = dublesDoCupom({ cartela: okSql(noTeto) })
    const r = await cartela(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({
      ok: true,
      dados: { acumulado: 200, teto: 200, pontos_perdidos: 6, proxima_faixa: null, atividade: [] },
    })
  })

  test('"faltam" é calculado pelo serviço a partir do acumulado (o do banco não manda)', async () => {
    const outra = {
      ...CARTELA_DO_BANCO,
      acumulado: 0,
      proxima_faixa: { id: 1, nome: 'Faixa 30', faixa_pontos: 30, faltam: 99 },
    }
    const { deps } = dublesDoCupom({ cartela: okSql(outra) })
    const r = await cartela(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({ ok: true, dados: { proxima_faixa: { faltam: 30 } } })
  })

  test('cupom na atividade sem CNPJ ou brinde sem nome → erro_interno (nada de rótulo inventado)', async () => {
    const quebrada = {
      ...CARTELA_DO_BANCO,
      atividade: [{ tipo: 'brinde', status: 'solicitado', em: '2026-10-22T10:00:00+00:00', pontos: 0 }],
    }
    const { deps } = dublesDoCupom({ cartela: okSql(quebrada) })
    expect(await cartela(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

describe('S05-04 historico cupons por cursor (keyset (created_at, id) decrescente)', () => {
  /** 45 cupons; em pares com o mesmo `created_at`, e datas que só diferem nos microssegundos. */
  const LINHAS = Array.from({ length: 45 }, (_v, i) => {
    const id = i + 1
    const par = Math.floor(id / 2)
    const em = `2026-10-25T14:00:${String(Math.floor(par / 10)).padStart(2, '0')}.000${String(par % 10).padStart(3, '0')}+00:00`
    return { id, em }
  })

  function bancoComKeyset(recebidos: unknown[]) {
    return (args: Readonly<Record<string, unknown>>): RespostaSql => {
      recebidos.push({ em: args.p_antes_em, id: args.p_antes_id, limite: args.p_limite })
      const antesEm = args.p_antes_em as string | null
      const antesId = args.p_antes_id as number | null
      const ordenadas = [...LINHAS].sort((a, b) => (a.em === b.em ? b.id - a.id : a.em < b.em ? 1 : -1))
      const depois =
        antesEm === null
          ? ordenadas
          : ordenadas.filter((l) => l.em < antesEm || (l.em === antesEm && antesId !== null && l.id < antesId))
      const pagina = depois.slice(0, Number(args.p_limite))
      return okSql({ itens: pagina.map((l) => cupomDoBanco(l.id, { enviado_em: l.em })) })
    }
  }

  test('45 cupons com --limite 20 → 3 páginas (20, 20, 5), sem repetir nem faltar, em ordem decrescente', async () => {
    const recebidos: unknown[] = []
    const { deps } = dublesDoCupom({ historico_cupons: bancoComKeyset(recebidos) })
    const paginas: number[][] = []
    let cursor: string | undefined
    for (let i = 0; i < 5; i++) {
      const entrada = cursor === undefined ? { limite: 20 } : { limite: 20, cursor }
      const r = await historicoCupons(deps, { entrada, token: TOKEN, ctx: CTX })
      if (!r.ok) throw new Error(r.erro)
      paginas.push(r.dados.itens.map((c) => c.id))
      if (r.dados.proximo_cursor === null) break
      cursor = r.dados.proximo_cursor
    }
    expect(paginas.map((p) => p.length)).toEqual([20, 20, 5])
    const todos = paginas.flat()
    expect(new Set(todos).size).toBe(45)
    const esperado = [...LINHAS].sort((a, b) => (a.em === b.em ? b.id - a.id : a.em < b.em ? 1 : -1)).map((l) => l.id)
    expect(todos).toEqual(esperado)
    // O cursor leva ao banco a data exata que ele devolveu, com os microssegundos.
    expect(recebidos[1]).toMatchObject({ em: expect.stringMatching(/\.\d{6}\+00:00$/) as unknown, limite: 20 })
  })

  test('sem --limite, o padrão é 20; o cursor é a posição do último item', async () => {
    const { deps, rpc } = dublesDoCupom({ historico_cupons: bancoComKeyset([]) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(argsDe(rpc, 'historico_cupons')).toMatchObject({
      p_antes_em: null,
      p_antes_id: null,
      p_limite: 20,
      p_id: null,
    })
    const ultimo = r.ok ? r.dados.itens.at(-1) : undefined
    const proximo = r.ok && r.dados.proximo_cursor !== null ? decodificarCursor(r.dados.proximo_cursor) : null
    expect(proximo?.id).toBe(ultimo?.id)
  })

  test('cada item com os campos do contrato (H2): protocolo, CNPJ formatado, mês/ano, quantidade total', async () => {
    const reprovado = cupomDoBanco(7, {
      status: 'reprovado',
      pontos: 0,
      motivo: 'Foto ilegível',
      pode_reenviar: true,
      prazo_ate: null,
      loja: 'FULANO 12345678909',
      itens: [
        { sku: 'trad', nome: 'Baly Tradicional', embalagem: '2 L', qtd: 2, qtd_aprovada: null },
        { sku: 'kids', nome: 'Baly Kids', embalagem: '200 ml', qtd: 3, qtd_aprovada: null },
      ],
    })
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [reprovado] }) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r.ok).toBe(true)
    const item = r.ok ? r.dados.itens[0] : undefined
    expect(Object.keys(item ?? {}).sort()).toEqual(CHAVES_DO_ITEM_DE_CUPOM)
    expect(item).toMatchObject({
      id: 7,
      protocolo: 'C-7',
      loja: 'FULANO',
      cnpj: 'H1.7UG.Q3P/HUND-84',
      emissao: '10/2026',
      enviado_em: '2026-10-25T14:00:00.123Z',
      status: 'reprovado',
      pontos: 0,
      qtd_total: 5,
      chave: CHAVE,
      motivo: 'Foto ilegível',
      pode_reenviar: true,
      prazo_ate: null,
    })
    expect(r.ok && r.dados.proximo_cursor).toBeNull()
    semInternos(r)
  })

  test('pode_reenviar e motivo só em cupom reprovado; prazo só em análise (mesmo que o banco erre)', async () => {
    const errado = cupomDoBanco(8, { status: 'aprovado', pode_reenviar: true, motivo: 'Foto ilegível', pontos: 12 })
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [errado] }) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({ ok: true, dados: { itens: [{ pode_reenviar: false, motivo: null, prazo_ate: null }] } })
  })

  test('S-14: devolvido para correção, com o motivo, o texto, o prazo em ISO e "Corrigir cupom"', async () => {
    const devolvido = cupomDoBanco(9, {
      status: 'devolvido',
      pontos: 0,
      prazo_ate: null,
      devolucao: { motivo: 'itens', texto: 'Os itens não conferem com o cupom.', ate: '2027-03-01T02:59:59+00:00' },
      pode_corrigir: true,
    })
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [devolvido] }) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({
      ok: true,
      dados: {
        itens: [
          {
            status: 'devolvido',
            pontos: 0,
            devolucao: {
              motivo: 'itens',
              texto: 'Os itens não conferem com o cupom.',
              ate: '2027-03-01T02:59:59.000Z',
            },
            pode_corrigir: true,
            pode_reenviar: false,
          },
        ],
      },
    })
  })

  test('S-14: devolução e "Corrigir" só no devolvido; sem a migração (sem os campos), nulo e falso', async () => {
    const errado = cupomDoBanco(10, {
      status: 'em_analise',
      devolucao: { motivo: 'foto', texto: 'A foto está ilegível ou cortada.', ate: '2027-03-01T02:59:59+00:00' },
      pode_corrigir: true,
    })
    const antigo = cupomDoBanco(11)
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [errado, antigo] }) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({
      ok: true,
      dados: {
        itens: [
          { devolucao: null, pode_corrigir: false },
          { devolucao: null, pode_corrigir: false },
        ],
      },
    })
  })

  test('S-23: "Ver mais" só no recusado que o banco marca; sem a migração (sem o campo), sem o link', async () => {
    const recusado = cupomDoBanco(12, { status: 'reprovado', pontos: 0, prazo_ate: null, ver_mais: true })
    const errado = cupomDoBanco(13, { status: 'aprovado', pontos: 9, prazo_ate: null, ver_mais: true })
    // O banco antes do `aplicar` da cupom_do_participante: o campo não vem, e a tela do cupom ainda não existe.
    const antigo = cupomDoBanco(14, { status: 'reprovado', pontos: 0, prazo_ate: null })
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [recusado, errado, antigo] }) })
    const r = await historicoCupons(deps, { entrada: {}, token: TOKEN, ctx: CTX })
    expect(r.ok && r.dados.itens.map((i) => [i.id, i.ver_mais])).toEqual([
      [12, true],
      [13, false],
      [14, false],
    ])
  })
})

describe('S05-05 historico resgates', () => {
  test('S-16: o link de rastreio passa; sem a chave (banco antigo) ou fora do formato, nulo', async () => {
    const link = 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789'
    const { deps } = dublesDoCupom({
      historico_resgates: okSql({
        itens: [
          resgateDoBanco(5, { rastreio_url: link }),
          resgateDoBanco(4),
          resgateDoBanco(3, { rastreio_url: 'javascript:alert(1)' }),
        ],
      }),
    })
    const r = await historicoResgates(deps, { entrada: { limite: 5 }, token: TOKEN, ctx: CTX })
    expect(r.ok && r.dados.itens.map((i) => i.rastreio_url)).toEqual([link, null, null])
  })

  test('S-09: brinde da faixa com o prazo; linha do tempo em ordem, rastreio; cancelado sem o motivo interno', async () => {
    const cancelado = resgateDoBanco(2, {
      status: 'cancelado',
      rastreio: null,
      eventos: [
        { status: 'solicitado', em: '2026-10-24T14:00:00+00:00' },
        { status: 'cancelado', em: '2026-10-24T18:00:00+00:00' },
      ],
    })
    const comFoto = resgateDoBanco(3, {
      premio: { nome: 'Copo Baly', modelo: 'Copo 500 ml', imagem_path: FOTO_DO_PREMIO },
    })
    const { deps } = dublesDoCupom({ historico_resgates: okSql({ itens: [comFoto, cancelado] }) })
    const r = await historicoResgates(deps, { entrada: { limite: 5 }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({
      ok: true,
      dados: {
        itens: [
          {
            id: 3,
            protocolo: 'BALY-2026-000003',
            origem: 'faixa',
            premio: {
              nome: 'Copo Baly',
              modelo: 'Copo 500 ml',
              imagem_url: `${PROJETO}/storage/v1/object/public/premios/${FOTO_DO_PREMIO}`,
            },
            faixa_pontos: 30,
            em: '2026-10-25T14:00:00.123Z',
            status: 'enviado',
            eventos: [
              { status: 'solicitado', em: '2026-10-25T14:00:00.123Z' },
              { status: 'aprovado', em: '2026-10-25T15:00:00.000Z' },
              { status: 'separado', em: '2026-10-25T16:00:00.000Z' },
              { status: 'enviado', em: '2026-10-25T17:00:00.000Z' },
            ],
            rastreio: 'BR123456789',
            rastreio_url: null,
            cancelado: false,
            confirmado_em: '2026-10-25T14:00:00.123Z',
            prazo_postagem_ate: '2026-11-24T14:00:00.123Z',
          },
          {
            id: 2,
            protocolo: 'BALY-2026-000002',
            origem: 'faixa',
            premio: { nome: 'Copo Baly', modelo: 'Copo 500 ml', imagem_url: null },
            faixa_pontos: 30,
            em: '2026-10-25T14:00:00.123Z',
            status: 'cancelado',
            eventos: [
              { status: 'solicitado', em: '2026-10-24T14:00:00.000Z' },
              { status: 'cancelado', em: '2026-10-24T18:00:00.000Z' },
            ],
            rastreio: null,
            rastreio_url: null,
            cancelado: true,
            confirmado_em: '2026-10-25T14:00:00.123Z',
            prazo_postagem_ate: '2026-11-24T14:00:00.123Z',
          },
        ],
        proximo_cursor: null,
      },
    })
    semInternos(r)
  })

  test('página cheia → cursor com a posição do último resgate', async () => {
    const { deps, rpc } = dublesDoCupom({
      historico_resgates: okSql({ itens: [resgateDoBanco(9), resgateDoBanco(8)] }),
    })
    const r = await historicoResgates(deps, { entrada: { limite: 2 }, token: TOKEN, ctx: CTX })
    expect(argsDe(rpc, 'historico_resgates')).toMatchObject({ p_antes_em: null, p_antes_id: null, p_limite: 2 })
    const proximo = r.ok && r.dados.proximo_cursor !== null ? decodificarCursor(r.dados.proximo_cursor) : null
    expect(proximo).toEqual({ em: '2026-10-25T14:00:00.123456+00:00', id: 8 })
  })
})

describe('cupom ver (S-04: um item do histórico, pelo protocolo)', () => {
  test('C-12 → p_id 12 e o item do contrato', async () => {
    const { deps, rpc } = dublesDoCupom({ historico_cupons: okSql({ itens: [cupomDoBanco(12)] }) })
    const r = await verCupom(deps, { entrada: { id: 'C-12' }, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({ ok: true, dados: { id: 12, protocolo: 'C-12', status: 'em_analise', pontos: 14 } })
    expect(argsDe(rpc, 'historico_cupons')).toMatchObject({ p_id: 12, p_antes_em: null, p_antes_id: null })
    semInternos(r)
  })

  test('cupom de outro participante (o banco devolve vazio) → cupom_nao_encontrado, igual a inexistente', async () => {
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [] }) })
    expect(await verCupom(deps, { entrada: { id: 99 }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'cupom_nao_encontrado',
    })
  })

  test('protocolo inválido → entrada_invalida, sem chamar o banco', async () => {
    const { deps, rpc } = dublesDoCupom()
    for (const id of ['C-0', 'abc', -1, 'C-12; drop']) {
      expect(await verCupom(deps, { entrada: { id }, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('S05-A4 sessão encerrada ou alheia → sessao_encerrada', () => {
  const casos = [
    ['cartela', cartela, 'cartela'],
    ['historico cupons', historicoCupons, 'historico_cupons'],
    ['historico resgates', historicoResgates, 'historico_resgates'],
    ['premios listar logado', premiosLogado, 'premios_logado'],
  ] as const

  test.each(casos)('%s', async (_nome, servico, funcao) => {
    const { deps } = dublesDoCupom({ [funcao]: SESSAO_ENCERRADA })
    expect(await servico(deps, { entrada: {}, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
  })

  test.each(casos)('%s sem token → nao_autenticado, sem chamar o banco', async (_nome, servico) => {
    const { deps, rpc } = dublesDoCupom()
    expect(await servico(deps, { entrada: {}, token: null, ctx: CTX })).toEqual({ ok: false, erro: 'nao_autenticado' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('S05-A5 cursor forjado e limite fora da faixa → entrada_invalida, sem chamar o banco', () => {
  const forjados = [
    'não-é-base64!',
    Buffer.from('{"em":"2026-10-25T14:00:00+00:00","id":1,"user_id":"outro"}').toString('base64url'),
    Buffer.from('[1,2]').toString('base64url'),
    'A'.repeat(1000),
  ]
  test.each([historicoCupons, historicoResgates])('%#', async (servico) => {
    const { deps, rpc } = dublesDoCupom()
    const entradas = [
      ...forjados.map((cursor) => ({ cursor })),
      { limite: 5000 },
      { limite: 0 },
      { limite: 1.5 },
      { limite: '20' },
      { user_id: '00000000-0000-4000-8000-000000000001' },
    ]
    for (const entrada of entradas) {
      expect(await servico(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  test('limite 200 passa; o banco recebe 200', async () => {
    const { deps, rpc } = dublesDoCupom({ historico_cupons: okSql({ itens: [] }) })
    const r = await historicoCupons(deps, { entrada: { limite: 200 }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: true, dados: { itens: [], proximo_cursor: null } })
    expect(argsDe(rpc, 'historico_cupons')).toMatchObject({ p_limite: 200 })
  })

  test('banco que devolve mais itens que o limite → erro_interno', async () => {
    const { deps } = dublesDoCupom({ historico_cupons: okSql({ itens: [cupomDoBanco(2), cupomDoBanco(1)] }) })
    expect(await historicoCupons(deps, { entrada: { limite: 1 }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
  })
})
