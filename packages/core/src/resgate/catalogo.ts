import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { entradaVazia } from '../conta/esquemas.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import type { Papel, ResultadoSql } from '../nucleo/servico.ts'
import { servico } from '../nucleo/servico.ts'
import {
  entradaAjustar,
  entradaCriarPremio,
  entradaEditarPremio,
  entradaId,
  entradaNomeDoProduto,
  entradaPontosDoProduto,
  entradaRepor,
  entradaSku,
  saidaEstoque,
  saidaEstoqueListar,
  saidaHistoricoDePontos,
  saidaNomeDoProduto,
  saidaPontosDoProduto,
  saidaPremioApagado,
  saidaPremioAtivo,
  saidaPremioCriado,
  saidaPremioId,
  saidaProdutoAtivo,
  saidaProdutosEquipe,
  saidaReposicao,
} from './esquemas.ts'

/**
 * Estoque (T1, T2, G8), produtos da equipe (G1 a G3) e prêmios (G5 a G7 e apagar), S-07. Papéis (DECISOES §2, R2):
 * repor = logística e gestão; ajustar = auditor e gestão; produtos = auditor e gestão; listar o estoque = logística,
 * auditor e gestão. Prêmios (as faixas, S-09): só o **administrador** (decisão do responsável de 04/11), o auditor com
 * `admin_roles.adm`; o pipeline exige o papel auditor (aal2, TOTP, sessão ≤ 8 h) e a função SQL confere a marca em
 * `private.eh_adm` (auditor sem ela: `sem_permissao`). O banco confere tudo de novo (`private.papel`) e grava auditoria
 * e alertas à gestão; o serviço só valida a forma e devolve os campos do contrato.
 */

const EDITORES: readonly [Papel, ...Papel[]] = ['auditor', 'gestao']
/** Faixas (prêmios): o administrador é auditor; a gestão nem chega ao banco. */
const ADMINISTRADOR: readonly [Papel, ...Papel[]] = ['auditor']

/** A lista do banco, só com os campos do contrato (o que não está no esquema não sai). */
function lista<T>(r: ResultadoSql, esquema: z.ZodType<T>): Resultado<T, CodigoErro> {
  if (!r.ok) return r
  const lido = esquema.safeParse(r.dados)
  return lido.success ? ok(lido.data) : falha('erro_interno')
}

// ── Estoque ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * `stock_list`: como a saída, mas com o caminho da foto (o serviço troca pela URL pública e o caminho não sai).
 * Descrição e caminho ausentes (banco ainda sem a migração brindes_especificacao) valem como nulos.
 */
const respostaEstoqueListar = z.array(
  saidaEstoqueListar.element
    .omit({ imagem_url: true, descricao: true })
    .extend({ descricao: z.string().nullish(), imagem_path: z.string().max(80).nullish() }),
)

/**
 * T1 e G4: a lista do estoque, também a lista de prêmios da equipe, com a descrição e a foto de cada faixa
 * (brindes_especificacao).
 */
export const estoqueListar = servico({
  nome: 'estoque.listar',
  entrada: entradaVazia,
  saida: saidaEstoqueListar,
  papeis: ['logistica', 'auditor', 'gestao'],
  executar: async (_dados, ajuda) => {
    const lida = lista(await ajuda.sql.chamar('stock_list'), respostaEstoqueListar)
    if (!lida.ok) return lida
    return ok(
      lida.dados.map(({ imagem_path, descricao, ...premio }) => ({
        ...premio,
        descricao: descricao ?? null,
        imagem_url: ajuda.urlDaImagemDoPremio(imagem_path),
      })),
    )
  },
})

const ESTOQUE = z.object({
  ok: z.literal(true),
  estoque_total: z.int(),
  disponivel: z.int(),
  estado: z.enum(['disponivel', 'ultimas_unidades', 'esgotado']),
  /** P-130: só no `restock`; ausente = primeira vez. */
  repetido: z.boolean().optional(),
})

function lerEstoque(dados: unknown) {
  const lido = ESTOQUE.safeParse(dados)
  if (!lido.success) return falha('erro_interno')
  const { estoque_total, disponivel, estado } = lido.data
  return ok({ estoque_total, disponivel, estado })
}

function lerReposicao(dados: unknown) {
  const lido = ESTOQUE.safeParse(dados)
  if (!lido.success) return falha('erro_interno')
  const { estoque_total, disponivel, estado, repetido } = lido.data
  return ok({ estoque_total, disponivel, estado, repetido: repetido ?? false })
}

/**
 * T2: soma ao total (1 até o teto); acima do parâmetro de reposição grande, o banco alerta a gestão. P-130: com o
 * `idem` (gerado aqui se não vier), repetir depois de um timeout não soma de novo: o banco devolve a primeira resposta
 * com `repetido`, e o mesmo `idem` com outros dados é `idem_reutilizado`.
 */
export const estoqueRepor = servico({
  nome: 'estoque.repor',
  entrada: entradaRepor,
  saida: saidaReposicao,
  erros: ['quantidade_invalida', 'premio_indisponivel', 'idem_reutilizado'],
  papeis: ['logistica', 'gestao'],
  registrarAcesso: 'estoque.repor',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('restock', {
      p_reward_id: dados.premio_id,
      p_quantidade: dados.quantidade,
      p_idem: dados.idem ?? randomUUID(),
    })
    return r.ok ? lerReposicao(r.dados) : r
  },
})

/** G8: novo total, nunca abaixo do reservado; motivo da lista fechada; sempre alerta à gestão. */
export const estoqueAjustar = servico({
  nome: 'estoque.ajustar',
  entrada: entradaAjustar,
  saida: saidaEstoque,
  erros: ['estoque_abaixo_reservado', 'quantidade_invalida', 'premio_indisponivel'],
  papeis: EDITORES,
  registrarAcesso: 'estoque.ajustar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('adjust_stock', {
      p_reward_id: dados.premio_id,
      p_total: dados.estoque_total,
      p_motivo: dados.motivo ?? null,
    })
    return r.ok ? lerEstoque(r.dados) : r
  },
})

// ── Produtos da equipe ──────────────────────────────────────────────────────────────────────────────────────────

/** G1: com o limite de alerta e a última mudança de pontos. */
export const produtosListar = servico({
  nome: 'produtos.listarEquipe',
  entrada: entradaVazia,
  saida: saidaProdutosEquipe,
  papeis: EDITORES,
  executar: async (_dados, { sql }) => lista(await sql.chamar('catalog_staff_list'), saidaProdutosEquipe),
})

const PONTOS = z.object({
  ok: z.literal(true),
  sku: z.string(),
  pontos_antes: z.int(),
  pontos_depois: z.int(),
  vale_desde: z.string(),
})

/** G2: vale só para cupons enviados a partir de agora (os pontos do cupom são congelados no envio). */
export const produtosPontos = servico({
  nome: 'produtos.pontos',
  entrada: entradaPontosDoProduto,
  saida: saidaPontosDoProduto,
  erros: ['sku_inexistente', 'pontos_invalidos'],
  papeis: EDITORES,
  registrarAcesso: 'produtos.pontos',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('set_product_points', { p_sku: dados.sku, p_pontos: dados.pontos })
    if (!r.ok) return r
    const lido = PONTOS.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { sku, pontos_antes, pontos_depois, vale_desde } = lido.data
    return ok({ sku, pontos_antes, pontos_depois, vale_desde })
  },
})

const NOME = z.object({ ok: z.literal(true), sku: z.string(), nome_antes: z.string(), nome_depois: z.string() })

/**
 * Mudar o nome do produto (09/11, auditor e gestão): só o nome, a embalagem fica. O banco trava a linha e alerta a
 * gestão com o antes e o depois (`produto_renomeado`); o mesmo nome não gera alerta. Cupons guardam o SKU, não o nome.
 */
export const produtosNome = servico({
  nome: 'produtos.nome',
  entrada: entradaNomeDoProduto,
  saida: saidaNomeDoProduto,
  erros: ['sku_inexistente', 'nome_do_produto_invalido'],
  papeis: EDITORES,
  registrarAcesso: 'produtos.nome',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('set_product_name', { p_sku: dados.sku, p_nome: dados.nome })
    if (!r.ok) return r
    const lido = NOME.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { sku, nome_antes, nome_depois } = lido.data
    return ok({ sku, nome_antes, nome_depois })
  },
})

/** G2 (pode cair): as últimas 200 mudanças de pontos do produto. */
export const produtosHistorico = servico({
  nome: 'produtos.historico',
  entrada: entradaSku,
  saida: saidaHistoricoDePontos,
  papeis: EDITORES,
  executar: async (dados, { sql }) =>
    lista(await sql.chamar('product_points_history_list', { p_sku: dados.sku }), saidaHistoricoDePontos),
})

const PRODUTO_ATIVO = z.object({ ok: z.literal(true), sku: z.string(), ativo: z.boolean() })

function ativacaoDoProduto(ativo: boolean) {
  return servico({
    nome: ativo ? 'produtos.ativar' : 'produtos.desativar',
    entrada: entradaSku,
    saida: saidaProdutoAtivo,
    erros: ['sku_inexistente'],
    papeis: EDITORES,
    registrarAcesso: ativo ? 'produtos.ativar' : 'produtos.desativar',
    executar: async (dados, { sql }) => {
      const r = await sql.chamar('set_product_active', { p_sku: dados.sku, p_ativo: ativo })
      if (!r.ok) return r
      const lido = PRODUTO_ATIVO.safeParse(r.dados)
      return lido.success ? ok({ sku: lido.data.sku, ativo: lido.data.ativo }) : falha('erro_interno')
    },
  })
}

/** G3. */
export const produtosAtivar = ativacaoDoProduto(true)
export const produtosDesativar = ativacaoDoProduto(false)

// ── Prêmios ─────────────────────────────────────────────────────────────────────────────────────────────────────

const PREMIO_ID = z.object({ ok: z.literal(true), id: z.int().positive() })
/** P-130: `repetido` ausente = primeira vez. */
const PREMIO_CRIADO = PREMIO_ID.extend({ repetido: z.boolean().optional() })

/**
 * G5: nasce **inativo** (ativar é outro passo, cada um com alerta à gestão). P-130: com o `idem` (gerado aqui se não
 * vier), repetir depois de um timeout devolve o mesmo prêmio (`repetido`), sem criar outro; o mesmo `idem` com outros
 * dados é `idem_reutilizado`.
 */
export const premiosCriar = servico({
  nome: 'premios.criar',
  entrada: entradaCriarPremio,
  saida: saidaPremioCriado,
  erros: ['idem_reutilizado'],
  papeis: ADMINISTRADOR,
  registrarAcesso: 'premios.criar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('create_reward', {
      p_nome: dados.nome,
      p_faixa_pontos: dados.faixa_pontos,
      p_modelo: dados.modelo,
      p_valor_mercado: dados.valor_mercado,
      p_estoque_inicial: dados.estoque_inicial,
      p_ordem: dados.ordem ?? 0,
      p_idem: dados.idem ?? randomUUID(),
    })
    if (!r.ok) return r
    const lido = PREMIO_CRIADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({ id: lido.data.id, ativo: false as const, repetido: lido.data.repetido ?? false })
  },
})

/**
 * G6: nulo = não muda; a faixa só muda com o prêmio desativado (`faixa_ativa`, S-09: desativar, editar e ativar de
 * novo, para a concessão retroativa valer) e se nunca teve resgate (`premio_com_resgate`). Nome e modelo não mudam
 * depois do primeiro brinde não cancelado (`faixa_com_brindes`, recusa devolvida pelo banco); valor, ordem e a
 * descrição (brindes_especificacao: texto simples, vazio tira), sim.
 */
export const premiosEditar = servico({
  nome: 'premios.editar',
  entrada: entradaEditarPremio,
  saida: saidaPremioId,
  erros: ['premio_com_resgate', 'premio_indisponivel', 'faixa_ativa', 'faixa_com_brindes', 'descricao_invalida'],
  papeis: ADMINISTRADOR,
  registrarAcesso: 'premios.editar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('update_reward', {
      p_id: dados.id,
      p_nome: dados.nome ?? null,
      p_faixa_pontos: dados.faixa_pontos ?? null,
      p_modelo: dados.modelo ?? null,
      p_valor_mercado: dados.valor_mercado ?? null,
      p_ordem: dados.ordem ?? null,
      // Só quando veio: sem ela, a chamada acha a função com ou sem o parâmetro novo (o código pode subir antes do
      // `db push` da brindes_especificacao, e editar nome, valor ou ordem continua funcionando).
      ...(dados.descricao === undefined ? {} : { p_descricao: dados.descricao }),
    })
    if (!r.ok) return r
    const lido = PREMIO_ID.safeParse(r.dados)
    return lido.success ? ok({ id: lido.data.id }) : falha('erro_interno')
  },
})

const PREMIO_ATIVO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  ativo: z.boolean(),
  retroativos: z.object({ concedidos: z.int().min(0), restantes: z.int().min(0) }),
})

/**
 * G7 (S-09): ativar concede a faixa, retroativamente e em lote (`faixas_lote`), a quem já tem o acumulado; com
 * `restantes` > 0, chamar `premios ativar` de novo conclui (a faixa já ativa só continua o lote). Desativar não tira
 * brinde concedido.
 */
function ativacaoDoPremio(ativo: boolean) {
  return servico({
    nome: ativo ? 'premios.ativar' : 'premios.desativar',
    entrada: entradaId,
    saida: saidaPremioAtivo,
    erros: ['premio_indisponivel'],
    papeis: ADMINISTRADOR,
    registrarAcesso: ativo ? 'premios.ativar' : 'premios.desativar',
    executar: async (dados, { sql }) => {
      const r = await sql.chamar('set_reward_active', { p_id: dados.id, p_ativo: ativo })
      if (!r.ok) return r
      const lido = PREMIO_ATIVO.safeParse(r.dados)
      if (!lido.success) return falha('erro_interno')
      const { id, ativo: ativoAgora, retroativos } = lido.data
      return ok({ id, ativo: ativoAgora, retroativos: { ...retroativos } })
    },
  })
}

/** G7: prêmio que teve resgate nunca é apagado, só desativado. */
export const premiosAtivar = ativacaoDoPremio(true)
export const premiosDesativar = ativacaoDoPremio(false)

/** G9 (acréscimo ao contrato): só o prêmio nunca usado (nenhum resgate, nem cancelado). */
export const premiosApagar = servico({
  nome: 'premios.apagar',
  entrada: entradaId,
  saida: saidaPremioApagado,
  erros: ['premio_com_resgate', 'premio_indisponivel'],
  papeis: ADMINISTRADOR,
  registrarAcesso: 'premios.apagar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('delete_reward', { p_id: dados.id })
    if (!r.ok) return r
    const lido = PREMIO_ID.safeParse(r.dados)
    return lido.success ? ok({ id: lido.data.id, apagado: true as const }) : falha('erro_interno')
  },
})
