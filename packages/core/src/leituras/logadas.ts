import type { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { formatarCnpj } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { ehLinkDeRastreio } from '../nucleo/link.ts'
import { servico } from '../nucleo/servico.ts'
import type { ChamadorSql, ResultadoSql } from '../nucleo/servico.ts'
import { codificarCursor } from './cursor.ts'
import {
  entradaLista,
  entradaVazia,
  LIMITE_PADRAO,
  saidaCartela,
  saidaHistoricoCupons,
  saidaHistoricoResgates,
  saidaPremiosLogado,
} from './esquemas.ts'
import type {
  FaixaDoParticipante,
  ItemHistoricoCupom,
  ItemHistoricoResgate,
  SaidaCartela,
  SaidaHistoricoCupons,
  SaidaHistoricoResgates,
  SaidaPremiosLogado,
} from './esquemas.ts'
import { emissaoDoAamm, rotuloDaLoja, semCpf } from './formatos.ts'
import {
  FUNCOES_SQL_DAS_LEITURAS,
  respostaCartela,
  respostaHistoricoCupons,
  respostaHistoricoResgates,
  respostaPremiosLogado,
} from './sql.ts'
import type { respostaCupom, respostaFaixa, respostaResgate } from './sql.ts'

/**
 * Leituras logadas do participante (S-05; DECISOES-DIA-0 §2): cada uma chama uma função `service_role` com
 * `p_user_id` + `p_session_id` da sessão verificada, e o banco confere a sessão (token de quem saiu não lê:
 * `sessao_encerrada`). A RLS e o GRANT de coluna ficam como segunda barreira. A resposta do banco é conferida por Zod
 * e a saída é montada campo a campo: nada de score, sinais, sinalização nem motivo interno.
 */

type Montado<T> = Resultado<T, CodigoErro>

function lerResposta<T>(resultado: ResultadoSql, esquema: z.ZodType<T>): Montado<T> {
  if (!resultado.ok) return resultado
  const lida = esquema.safeParse(resultado.dados)
  return lida.success ? ok(lida.data) : falha('erro_interno')
}

/** Página cheia: há mais, e o cursor é a posição (data crua do banco, id) do último item. */
function proximoCursor(itens: readonly { readonly em: string; readonly id: number }[], limite: number): string | null {
  const ultimo = itens.at(-1)
  return itens.length === limite && ultimo !== undefined ? codificarCursor(ultimo) : null
}

// ── faixas (S-09) ──────────────────────────────────────────────────────────────────────────────────────────────

/** O caminho da foto (do banco) → URL pública do bucket `premios`, montada pelo núcleo com a URL do projeto. */
type UrlDaImagem = (caminho: string | null | undefined) => string | null

/**
 * Uma faixa do banco → item do contrato; `null` se o prazo do brinde não for data. Nada de estoque sai daqui, nem o
 * caminho da foto (só a URL pública).
 */
function faixaDoBanco(f: z.output<typeof respostaFaixa>, urlDaImagem: UrlDaImagem): FaixaDoParticipante | null {
  const { id, nome, modelo, faixa_pontos, atingida, brinde } = f
  const descricao = f.descricao ?? null
  const imagem_url = urlDaImagem(f.imagem_path)
  if (brinde === null) return { id, nome, modelo, faixa_pontos, descricao, imagem_url, atingida, brinde: null }
  const prazo = brinde.prazo_postagem_ate === null ? null : paraTs(brinde.prazo_postagem_ate)
  if (brinde.prazo_postagem_ate !== null && prazo === null) return null
  const confirmacao = brinde.confirmado_em ?? null
  const confirmado_em = confirmacao === null ? null : paraTs(confirmacao)
  if (confirmacao !== null && confirmado_em === null) return null
  return {
    id,
    nome,
    modelo,
    faixa_pontos,
    descricao,
    imagem_url,
    atingida,
    brinde: {
      id: brinde.id ?? null,
      protocolo: brinde.protocolo,
      status: brinde.status,
      confirmado_em,
      prazo_postagem_ate: prazo,
      correcao: brinde.correcao ?? null,
    },
  }
}

function faixasDoBanco(
  faixas: readonly z.output<typeof respostaFaixa>[],
  urlDaImagem: UrlDaImagem,
): Montado<FaixaDoParticipante[]> {
  const montadas: FaixaDoParticipante[] = []
  for (const f of faixas) {
    const faixa = faixaDoBanco(f, urlDaImagem)
    if (faixa === null) return falha('erro_interno')
    montadas.push(faixa)
  }
  return ok(montadas)
}

// ── cartela (A4 a A7) ──────────────────────────────────────────────────────────────────────────────────────────

function montarCartela(dados: z.output<typeof respostaCartela>, urlDaImagem: UrlDaImagem): Montado<SaidaCartela> {
  const atividade: SaidaCartela['atividade'] = []
  for (const a of dados.atividade) {
    const em = paraTs(a.em)
    const rotulo =
      a.tipo === 'cupom'
        ? a.cnpj === null || a.cnpj === undefined
          ? null
          : rotuloDaLoja(a.loja ?? null, a.cnpj)
        : (a.nome ?? null)
    if (em === null || rotulo === null) return falha('erro_interno')
    atividade.push({ tipo: a.tipo, status: a.status, rotulo, em, pontos: a.pontos })
  }
  const faixas = faixasDoBanco(dados.faixas, urlDaImagem)
  if (!faixas.ok) return faixas
  const proxima = dados.proxima_faixa
  return ok({
    acumulado: dados.acumulado,
    teto: dados.teto,
    pontos_perdidos: dados.pontos_perdidos,
    em_analise: dados.em_analise,
    faixas: faixas.dados,
    proxima_faixa:
      proxima === null
        ? null
        : {
            id: proxima.id,
            nome: proxima.nome,
            faixa_pontos: proxima.faixa_pontos,
            faltam: proxima.faixa_pontos - dados.acumulado,
          },
    atividade,
  })
}

/**
 * `cartela` (A4 a A7, S-09): acumulado até o teto, pontos perdidos, "+N em análise", as faixas com o brinde de cada
 * uma, a próxima faixa e a atividade. Sem disponível, usados nem estoque (não há débito).
 */
export const cartela = servico({
  nome: 'leituras.cartela',
  entrada: entradaVazia,
  saida: saidaCartela,
  executar: async (_dados, ajuda) => {
    const lida = lerResposta(await ajuda.sql.chamar(FUNCOES_SQL_DAS_LEITURAS.cartela), respostaCartela)
    return lida.ok ? montarCartela(lida.dados, (caminho) => ajuda.urlDaImagemDoPremio(caminho)) : lida
  },
})

// ── historico cupons (H2, H3) e cupom ver ──────────────────────────────────────────────────────────────────────

/**
 * Um cupom do banco → item do contrato (H2). Motivo e "Enviar novamente" só em reprovado; prazo só em análise, mesmo
 * que o banco mande outra coisa. `null` se uma data não for data.
 */
export function itemDoCupom(c: z.output<typeof respostaCupom>): ItemHistoricoCupom | null {
  const enviadoEm = paraTs(c.enviado_em)
  const emissao = emissaoDoAamm(c.emitido_aamm)
  const prazo = c.status === 'em_analise' && c.prazo_ate !== null ? paraTs(c.prazo_ate) : null
  if (enviadoEm === null || emissao === null || (c.status === 'em_analise' && c.prazo_ate !== null && prazo === null)) {
    return null
  }
  const reprovado = c.status === 'reprovado'
  const devolvido = c.status === 'devolvido'
  // S-14: o motivo e o prazo só no devolvido (o banco manda nulo nos outros; sem a migração, nem manda).
  const devolucao = devolvido ? (c.devolucao ?? null) : null
  const ate = devolucao === null ? null : paraTs(devolucao.ate)
  return {
    id: c.id,
    protocolo: `C-${String(c.id)}`,
    loja: semCpf(c.loja),
    cnpj: formatarCnpj(c.cnpj),
    uf: c.uf,
    emissao,
    enviado_em: enviadoEm,
    status: c.status,
    pontos: c.pontos,
    corrigido: c.corrigido,
    qtd_total: c.itens.reduce((soma, item) => soma + item.qtd, 0),
    itens: c.itens.map(({ sku, nome, embalagem, qtd, qtd_aprovada }) => ({ sku, nome, embalagem, qtd, qtd_aprovada })),
    chave: c.chave,
    motivo: reprovado ? c.motivo : null,
    pode_reenviar: reprovado && c.pode_reenviar,
    prazo_ate: prazo,
    devolucao: devolucao === null || ate === null ? null : { motivo: devolucao.motivo, texto: devolucao.texto, ate },
    pode_corrigir: devolvido && c.pode_corrigir === true,
    // S-23: só no recusado e só com o banco que já tem a tela (sem a migração, o campo não vem).
    ver_mais: reprovado && c.ver_mais === true,
  }
}

/** `historico_cupons` com a sessão; `p_id` nulo = lista, `p_id` = um cupom só (`cupom ver`). */
export async function chamarHistoricoCupons(
  sql: ChamadorSql,
  args: { readonly antes: { em: string; id: number } | null; readonly limite: number; readonly id: number | null },
): Promise<Montado<{ itens: ItemHistoricoCupom[]; posicoes: { em: string; id: number }[] }>> {
  const lida = lerResposta(
    await sql.chamar(FUNCOES_SQL_DAS_LEITURAS.historicoCupons, {
      p_antes_em: args.antes?.em ?? null,
      p_antes_id: args.antes?.id ?? null,
      p_limite: args.limite,
      p_id: args.id,
    }),
    respostaHistoricoCupons,
  )
  if (!lida.ok) return lida
  if (lida.dados.itens.length > args.limite) return falha('erro_interno')
  const itens: ItemHistoricoCupom[] = []
  for (const cupom of lida.dados.itens) {
    const item = itemDoCupom(cupom)
    if (item === null) return falha('erro_interno')
    itens.push(item)
  }
  return ok({ itens, posicoes: lida.dados.itens.map((c) => ({ em: c.enviado_em, id: c.id })) })
}

/** `historico cupons` (H2): do mais novo para o mais antigo, por cursor. */
export const historicoCupons = servico({
  nome: 'leituras.historico_cupons',
  entrada: entradaLista,
  saida: saidaHistoricoCupons,
  executar: async ({ cursor, limite = LIMITE_PADRAO }, { sql }): Promise<Montado<SaidaHistoricoCupons>> => {
    const lida = await chamarHistoricoCupons(sql, { antes: cursor ?? null, limite, id: null })
    if (!lida.ok) return lida
    return ok({ itens: lida.dados.itens, proximo_cursor: proximoCursor(lida.dados.posicoes, limite) })
  },
})

// ── historico resgates (H4) ────────────────────────────────────────────────────────────────────────────────────

function itemDoResgate(r: z.output<typeof respostaResgate>, urlDaImagem: UrlDaImagem): ItemHistoricoResgate | null {
  const em = paraTs(r.em)
  const eventos: ItemHistoricoResgate['eventos'] = []
  for (const evento of r.eventos) {
    const quando = paraTs(evento.em)
    if (quando === null) return null
    eventos.push({ status: evento.status, em: quando })
  }
  if (em === null) return null
  const prazo = r.prazo_postagem_ate === null ? null : paraTs(r.prazo_postagem_ate)
  if (r.prazo_postagem_ate !== null && prazo === null) return null
  const confirmacao = r.confirmado_em ?? null
  const confirmado_em = confirmacao === null ? null : paraTs(confirmacao)
  if (confirmacao !== null && confirmado_em === null) return null
  return {
    id: r.id,
    protocolo: r.protocolo,
    origem: r.origem,
    premio: { nome: r.premio.nome, modelo: r.premio.modelo, imagem_url: urlDaImagem(r.premio.imagem_path) },
    faixa_pontos: r.faixa_pontos,
    em,
    status: r.status,
    eventos,
    rastreio: r.rastreio === '' ? null : r.rastreio,
    // S-16: o site nunca mostra um link fora do formato (o banco já confere).
    rastreio_url: ehLinkDeRastreio(r.rastreio_url) ? r.rastreio_url : null,
    cancelado: r.status === 'cancelado',
    confirmado_em,
    prazo_postagem_ate: prazo,
  }
}

/** `historico resgates` (H4, S-09): os brindes, com a faixa, o prazo de postagem e a linha do tempo. */
export const historicoResgates = servico({
  nome: 'leituras.historico_resgates',
  entrada: entradaLista,
  saida: saidaHistoricoResgates,
  executar: async ({ cursor, limite = LIMITE_PADRAO }, ajuda): Promise<Montado<SaidaHistoricoResgates>> => {
    const lida = lerResposta(
      await ajuda.sql.chamar(FUNCOES_SQL_DAS_LEITURAS.historicoResgates, {
        p_antes_em: cursor?.em ?? null,
        p_antes_id: cursor?.id ?? null,
        p_limite: limite,
      }),
      respostaHistoricoResgates,
    )
    if (!lida.ok) return lida
    if (lida.dados.itens.length > limite) return falha('erro_interno')
    const itens: ItemHistoricoResgate[] = []
    for (const resgate of lida.dados.itens) {
      const item = itemDoResgate(resgate, (caminho) => ajuda.urlDaImagemDoPremio(caminho))
      if (item === null) return falha('erro_interno')
      itens.push(item)
    }
    return ok({ itens, proximo_cursor: proximoCursor(lida.dados.itens, limite) })
  },
})

// ── premios listar logado (P1) ─────────────────────────────────────────────────────────────────────────────────

/** `premios listar` logado (P1, S-09): as faixas, atingidas pelo acumulado, com o brinde de cada uma; sem estoque. */
export const premiosLogado = servico({
  nome: 'leituras.premios_logado',
  entrada: entradaVazia,
  saida: saidaPremiosLogado,
  executar: async (_dados, ajuda): Promise<Montado<SaidaPremiosLogado>> => {
    const lida = lerResposta(await ajuda.sql.chamar(FUNCOES_SQL_DAS_LEITURAS.premios), respostaPremiosLogado)
    return lida.ok ? faixasDoBanco(lida.dados, (caminho) => ajuda.urlDaImagemDoPremio(caminho)) : lida
  },
})
