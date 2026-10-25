import { z } from 'zod'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import { ESTADOS_DO_PREMIO, STATUS_DO_CUPOM, STATUS_DO_RESGATE } from './esquemas.ts'

/**
 * Funções de leitura do participante (S-05), escritas pela frente B: `cartela` e históricos na `moderacao_v2`
 * (migração 3), `regras_publicas()` na mesma migração (P-060) e a do `premios listar` logado na migração 5, com nome
 * da B. As logadas são `stable`, `security definer`, `search_path = ''`, **só `service_role`**, conferem
 * `private.sessao_valida(p_user_id, p_session_id)` antes de tudo e leem só as linhas de `p_user_id`. `regras_publicas()`
 * é executável por `anon` e `authenticated` (exceção do lint 0029 na matriz do `000_invariantes`).
 *
 * **Assinaturas e retornos assumidos pela frente U** (a B confirma ou ajusta; o ajuste é só aqui):
 *
 * | chave              | função                | parâmetros além da sessão                                    | retorno (jsonb)          |
 * |--------------------|-----------------------|--------------------------------------------------------------|--------------------------|
 * | `cartela`          | `cartela`             | —                                                            | `respostaCartela`        |
 * | `historicoCupons`  | `historico_cupons`    | `p_antes_em`, `p_antes_id`, `p_limite` (≤ 200), `p_id`       | `{itens: [...]}`         |
 * | `historicoResgates`| `historico_resgates`  | `p_antes_em`, `p_antes_id`, `p_limite` (≤ 200)               | `{itens: [...]}`         |
 * | `premios`          | `premios_logado`      | —                                                            | lista de prêmios ativos  |
 * | `regras`           | `regras_publicas`     | (sem sessão; chave publicável)                               | `saidaRegras`            |
 *
 * Datas (`em`, `enviado_em`, `prazo_ate`) são o `timestamptz` como o jsonb o serializa (`…14:00:00.123456+00:00`):
 * o serviço converte para ISO na saída e usa a data crua no cursor. Sem `proximo`: página cheia = há mais.
 */
export const FUNCOES_SQL_DAS_LEITURAS = {
  cartela: 'cartela',
  historicoCupons: 'historico_cupons',
  historicoResgates: 'historico_resgates',
  premios: 'premios_logado',
  regras: 'regras_publicas',
} as const

const CNPJ = /^[0-9A-Z]{12}[0-9]{2}$/
const tsDoBanco = z.string().max(40)
const texto = (maximo: number) => z.string().min(1).max(maximo)

/**
 * `cartela`: números do livro-razão e dos cupons em análise, próximo prêmio (menor faixa ativa acima do disponível),
 * liberados (faixas ≤ disponível, ativas e com estoque) e as 5 atividades mais recentes, com `pontos` já com sinal.
 * Cupom traz `cnpj` e `loja` (de `private.nome_loja`); resgate traz `modelo`. O serviço monta o rótulo.
 */
export const respostaCartela = z.object({
  disponivel: z.int(),
  acumulado: z.int(),
  em_analise: z.int(),
  usados: z.int(),
  proximo_premio: z.object({ id: z.int(), nome: texto(80), faixa_pontos: z.int() }).nullable(),
  premios_liberados: z.object({
    quantidade: z.int(),
    maior: z.object({ id: z.int(), nome: texto(80) }).nullable(),
  }),
  atividade: z
    .array(
      z.object({
        tipo: z.enum(['cupom', 'resgate']),
        status: z.enum([...STATUS_DO_CUPOM, ...STATUS_DO_RESGATE]),
        em: tsDoBanco,
        pontos: z.int(),
        loja: z.string().max(200).nullish(),
        cnpj: z.string().regex(CNPJ).nullish(),
        modelo: texto(80).nullish(),
      }),
    )
    .max(5),
})

/**
 * Um cupom de `historico_cupons` (e do `cupom ver`, com `p_id`). `pontos` já pela regra do status (aprovado →
 * aprovados; em análise → declarados; reprovado ou estornado → 0); `motivo` = texto de `rejection_reasons`;
 * `pode_reenviar` = reprovado, motivo com reenvio e sem reenvio feito; `prazo_ate` só em análise.
 */
export const respostaCupom = z.object({
  id: z.int().positive(),
  loja: z.string().max(200).nullable(),
  cnpj: z.string().regex(CNPJ),
  uf: z.string().regex(/^[A-Z]{2}$/),
  emitido_aamm: z.string().regex(/^\d{4}$/),
  enviado_em: tsDoBanco,
  status: z.enum(STATUS_DO_CUPOM),
  pontos: z.int().nonnegative(),
  corrigido: z.boolean(),
  itens: z
    .array(
      z.object({
        sku: texto(31),
        nome: texto(80),
        embalagem: texto(40),
        qtd: z.int().positive(),
        qtd_aprovada: z.int().nonnegative().nullable(),
      }),
    )
    .max(50),
  chave: z.string().regex(REGEX_CHAVE),
  motivo: z.string().max(200).nullable(),
  pode_reenviar: z.boolean(),
  prazo_ate: tsDoBanco.nullable(),
})
export const respostaHistoricoCupons = z.object({ itens: z.array(respostaCupom).max(200) })

/** Um resgate de `historico_resgates`: eventos de `redemption_events` em ordem; nada de endereço, hash, idem ou motivo. */
export const respostaResgate = z.object({
  id: z.int().positive(),
  protocolo: texto(40),
  premio: z.object({ nome: texto(80), modelo: texto(80) }),
  pontos: z.int().positive(),
  em: tsDoBanco,
  status: z.enum(STATUS_DO_RESGATE),
  eventos: z.array(z.object({ status: z.enum(STATUS_DO_RESGATE), em: tsDoBanco })).max(20),
  rastreio: z.string().max(60).nullable(),
})
export const respostaHistoricoResgates = z.object({ itens: z.array(respostaResgate).max(200) })

/** Prêmios ativos, por faixa, com `disponivel` (só para quem está logado). */
export const respostaPremiosLogado = z
  .array(
    z.object({
      id: z.int().positive(),
      nome: texto(80),
      modelo: texto(80),
      faixa_pontos: z.int().positive(),
      estado: z.enum(ESTADOS_DO_PREMIO),
      disponivel: z.int().nonnegative(),
    }),
  )
  .max(200)

// ── Leitura pública (chave publicável, GRANT de coluna de `anon`) ─────────────────────────────────────────────────

/** Colunas pedidas a `products` (o GRANT de `anon` não tem `qtd_alerta`). */
export const COLUNAS_DOS_PRODUTOS = 'sku, nome, embalagem, pontos, acelerador, ativo, ordem'
/** Colunas pedidas a `reward_products` (o GRANT de `anon` não tem quantidades nem `valor_mercado`). */
export const COLUNAS_DOS_PREMIOS = 'id, nome, modelo, faixa_pontos, ativo, estado'

export const respostaProdutos = z
  .array(
    z.object({
      sku: texto(31),
      nome: texto(80),
      embalagem: texto(40),
      pontos: z.int().positive(),
      acelerador: z.boolean(),
      ativo: z.boolean(),
      ordem: z.int(),
    }),
  )
  .max(200)

export const respostaPremiosPublicos = z
  .array(
    z.object({
      id: z.int().positive(),
      nome: texto(80),
      modelo: texto(80),
      faixa_pontos: z.int().positive(),
      ativo: z.boolean(),
      estado: z.enum(ESTADOS_DO_PREMIO),
    }),
  )
  .max(200)
