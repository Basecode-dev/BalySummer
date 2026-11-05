import { z } from 'zod'
import type { Env } from '../config/env.ts'
import { criarClientePublico } from '../db/clientes.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servicoPublico } from '../nucleo/servico.ts'
import type { ServicoPublico } from '../nucleo/servico.ts'
import { entradaVazia, saidaCatalogo, saidaPremiosPublico, saidaRegras } from './esquemas.ts'
import type { ProdutoDoCatalogo, PremioPublico, SaidaRegras } from './esquemas.ts'
import {
  COLUNAS_DOS_PREMIOS,
  COLUNAS_DOS_PREMIOS_SEM_ESPECIFICACAO,
  COLUNAS_DOS_PRODUTOS,
  FUNCOES_SQL_DAS_LEITURAS,
  respostaPremiosPublicos,
  respostaProdutos,
} from './sql.ts'

/**
 * Leituras públicas (S-05; CONTRATO-TELAS S2 a S4): `catalogo`, `regras` e `premios listar` sem login, pela **chave
 * publicável**, sem sessão: enxergam o que um visitante anônimo enxerga (GRANT de coluna de `anon`). Na etapa das
 * telas, as páginas públicas são estáticas e revalidadas a cada 60 s; nenhuma consulta por visita anônima.
 */

/** O que as leituras públicas pedem à API (o real é `criarLeitorPublico`; os testes usam dublês). */
export interface LeitorPublico {
  produtosAtivos(): Promise<RespostaSql>
  premiosAtivos(): Promise<RespostaSql>
  regrasPublicas(): Promise<RespostaSql>
  /**
   * URL pública da foto do brinde (bucket `premios`) pelo caminho que a API devolveu, com a URL do projeto. Ausente: os
   * prêmios saem sem foto.
   */
  urlDaImagem?(caminho: string): string | null
}

interface RespostaDaApi {
  readonly data: unknown
  readonly error: { readonly code?: string; readonly message?: string } | null
}

/** Só `code` e `message` do erro: `details` e `hint` podem trazer dados e não saem daqui. */
function resposta({ data, error }: RespostaDaApi): RespostaSql {
  return { data: data ?? null, error: error === null ? null : { code: error.code, message: error.message } }
}

/** Coluna que a API não conhece (Postgres `undefined_column` ou o PostgREST sem a coluna no cache do esquema). */
const COLUNA_INEXISTENTE: ReadonlySet<string> = new Set(['42703', 'PGRST204'])

/** Leitor real: chave publicável, só ativos, no máximo 200 linhas (a API devolve até 1.000). */
export function criarLeitorPublico(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>): LeitorPublico {
  const cliente = criarClientePublico(env)
  return {
    produtosAtivos: async () =>
      resposta(
        await cliente
          .from('products')
          .select(COLUNAS_DOS_PRODUTOS)
          .eq('ativo', true)
          .order('ordem')
          .order('sku')
          .limit(200),
      ),
    premiosAtivos: async () => {
      const consultar = async (colunas: string) =>
        resposta(
          await cliente
            .from('reward_products')
            .select(colunas)
            .eq('ativo', true)
            .order('faixa_pontos')
            .order('id')
            .limit(200),
        )
      const r = await consultar(COLUNAS_DOS_PREMIOS)
      // Banco ainda sem a migração brindes_especificacao (o código pode subir antes do `db push`): sem a coluna nova,
      // as colunas de antes, e os prêmios saem sem descrição nem foto.
      return COLUNA_INEXISTENTE.has(r.error?.code ?? '') ? consultar(COLUNAS_DOS_PREMIOS_SEM_ESPECIFICACAO) : r
    },
    regrasPublicas: async () => resposta(await cliente.rpc(FUNCOES_SQL_DAS_LEITURAS.regras)),
    urlDaImagem: (caminho) => urlPublicaDaImagemDoPremio(env.SUPABASE_URL, caminho),
  }
}

type Montado<T> = Resultado<T, CodigoErro>

/** O que `regras_publicas()` devolve: como a saída, mas `cadastro_fim` vem com o fuso de São Paulo (setting). */
const respostaRegras = saidaRegras.extend({ cadastro_fim: z.iso.datetime({ offset: true }) })

/** Falha da API ou resposta fora do formato → `erro_interno` (a página pública mantém a última versão). */
function lerResposta<T>(
  resposta: RespostaSql,
  esquema: z.ZodType<T>,
  ajuda: { registrar(detalhe: string): void },
): Montado<T> {
  if (resposta.error !== null) {
    ajuda.registrar(`api ${resposta.error.code ?? '?'}`)
    return falha('erro_interno')
  }
  const lida = esquema.safeParse(resposta.data)
  if (lida.success) return ok(lida.data)
  ajuda.registrar('resposta_fora_do_formato')
  return falha('erro_interno')
}

export interface LeiturasPublicas {
  readonly catalogo: ServicoPublico<ProdutoDoCatalogo[]>
  readonly regras: ServicoPublico<SaidaRegras>
  readonly premios: ServicoPublico<PremioPublico[]>
}

export function criarLeiturasPublicas(leitor: LeitorPublico): LeiturasPublicas {
  return {
    /** `catalogo` (S3, K11): produtos ativos, na ordem do catálogo. */
    catalogo: servicoPublico({
      nome: 'leituras.catalogo',
      entrada: entradaVazia,
      saida: saidaCatalogo,
      executar: async (_dados, ajuda): Promise<Montado<ProdutoDoCatalogo[]>> => {
        const lida = lerResposta(await leitor.produtosAtivos(), respostaProdutos, ajuda)
        if (!lida.ok) return lida
        return ok(
          lida.dados
            .filter((p) => p.ativo)
            .map(({ sku, nome, embalagem, pontos, acelerador, ordem }) => ({
              sku,
              nome,
              embalagem,
              pontos,
              acelerador,
              imagem_url: null,
              ordem,
            })),
        )
      },
    }),

    /** `regras` (S4, L03; S-09): só a lista fechada de `regras_publicas()`. */
    regras: servicoPublico({
      nome: 'leituras.regras',
      entrada: entradaVazia,
      saida: saidaRegras,
      executar: async (_dados, ajuda): Promise<Montado<SaidaRegras>> => {
        const lida = lerResposta(await leitor.regrasPublicas(), respostaRegras, ajuda)
        if (!lida.ok) return lida
        const r = lida.dados
        return ok({
          max_pontos_cupom: r.max_pontos_cupom,
          max_cupons_dia: r.max_cupons_dia,
          max_fotos_cupom: r.max_fotos_cupom,
          foto_max_bytes: r.foto_max_bytes,
          prazo_analise_h: r.prazo_analise_h,
          compras_inicio: r.compras_inicio,
          compras_fim: r.compras_fim,
          // O banco guarda com o fuso (`2027-02-28T23:59:59-03:00`); o contrato fala em UTC (§1.1).
          cadastro_fim: new Date(r.cadastro_fim).toISOString(),
          max_pontos_cpf: r.max_pontos_cpf,
          modelos_aceitos: [...r.modelos_aceitos],
          idade_minima: r.idade_minima,
          suporte_url: r.suporte_url,
          termos: { regulamento: r.termos.regulamento, privacidade: r.termos.privacidade },
        })
      },
    }),

    /**
     * `premios listar` sem login (S2, S-09): as faixas ativas, sem estoque (só controle interno, D9), com a descrição e
     * a URL pública da foto (brindes_especificacao). O caminho da foto não sai.
     */
    premios: servicoPublico({
      nome: 'leituras.premios',
      entrada: entradaVazia,
      saida: saidaPremiosPublico,
      executar: async (_dados, ajuda): Promise<Montado<PremioPublico[]>> => {
        const lida = lerResposta(await leitor.premiosAtivos(), respostaPremiosPublicos, ajuda)
        if (!lida.ok) return lida
        return ok(
          lida.dados
            .filter((p) => p.ativo)
            .map(({ id, nome, modelo, faixa_pontos, descricao, imagem_path }) => ({
              id,
              nome,
              modelo,
              faixa_pontos,
              descricao: descricao ?? null,
              imagem_url:
                imagem_path === null || imagem_path === undefined ? null : (leitor.urlDaImagem?.(imagem_path) ?? null),
            })),
        )
      },
    }),
  }
}
