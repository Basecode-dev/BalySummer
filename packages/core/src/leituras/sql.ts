import { z } from 'zod'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import { STATUS_DO_CUPOM, STATUS_DO_RESGATE } from './esquemas.ts'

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
 * | `cupom` (S-23)     | `receipt_for_owner`   | `p_id`                                                       | `respostaCupomDoDono`    |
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
  cupom: 'receipt_for_owner',
} as const

const CNPJ = /^[0-9A-Z]{12}[0-9]{2}$/
const tsDoBanco = z.string().max(40)
const texto = (maximo: number) => z.string().min(1).max(maximo)

/**
 * Uma faixa de `private.faixas_do_participante` (S-09): ativa (ou desativada com brinde dele), atingida pelo acumulado
 * e o último brinde dele nela (protocolo, status e prazo de postagem), sem estoque.
 */
export const respostaFaixa = z.object({
  id: z.int().positive(),
  nome: texto(80),
  modelo: texto(80),
  faixa_pontos: z.int().positive(),
  /**
   * brindes_especificacao: até 600 caracteres no banco (pontos de código; um emoji são 2 unidades aqui). Ausentes no
   * banco ainda sem a migração (o código pode subir antes do `db push`): tratados como nulos.
   */
  descricao: texto(1200).nullish(),
  /** Caminho no bucket público `premios`; o serviço monta a URL e o caminho não sai na resposta. */
  imagem_path: z.string().max(80).nullish(),
  atingida: z.boolean(),
  brinde: z
    .object({
      /** resgate_confirmado: ausentes no banco ainda sem a migração (tratados como nulos). */
      id: z.int().positive().nullish(),
      protocolo: texto(40),
      status: z.enum(STATUS_DO_RESGATE),
      confirmado_em: tsDoBanco.nullish(),
      prazo_postagem_ate: tsDoBanco.nullable(),
      /** auditoria_resgates: o que corrigir, se o auditor devolveu (só enquanto `disponivel`). */
      correcao: z.string().max(500).nullish(),
    })
    .nullable(),
})

/**
 * `cartela` (S-09): acumulado até o teto, o teto, os pontos perdidos pelo teto, em análise, as faixas, a próxima faixa
 * (menor ativa acima do acumulado) e as 5 atividades mais recentes. Cupom traz `cnpj` e `loja` (de
 * `private.nome_loja`) e o crédito de fato; brinde traz `nome` e 0 pontos. O serviço monta o rótulo.
 */
export const respostaCartela = z.object({
  acumulado: z.int(),
  teto: z.int(),
  pontos_perdidos: z.int(),
  em_analise: z.int(),
  faixas: z.array(respostaFaixa).max(50),
  proxima_faixa: z.object({ id: z.int(), nome: texto(80), faixa_pontos: z.int(), faltam: z.int() }).nullable(),
  atividade: z
    .array(
      z.object({
        tipo: z.enum(['cupom', 'brinde']),
        status: z.enum([...STATUS_DO_CUPOM, ...STATUS_DO_RESGATE]),
        em: tsDoBanco,
        pontos: z.int(),
        loja: z.string().max(200).nullish(),
        cnpj: z.string().regex(CNPJ).nullish(),
        nome: texto(80).nullish(),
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
  /** S-14: opcionais, para o histórico não cair entre a publicação e o `aplicar` da migração (lição do P-333). */
  devolucao: z
    .object({ motivo: z.enum(['itens', 'foto', 'outra_nota']), texto: z.string().min(1).max(200), ate: tsDoBanco })
    .nullable()
    .optional(),
  pode_corrigir: z.boolean().optional(),
  /**
   * S-23: o recusado tem a tela do cupom ("Ver mais"). Opcional: antes do `aplicar` da migração o banco não manda o
   * campo nem tem a tela, e a linha fica sem o link.
   */
  ver_mais: z.boolean().optional(),
})
export const respostaHistoricoCupons = z.object({ itens: z.array(respostaCupom).max(200) })

/**
 * S-23: o cupom do próprio participante (`receipt_for_owner`; de outro dono ou inexistente, `receipt_not_found`).
 * Loja, emissão, `pontos` (os da tela), `pode_reenviar`, `pode_corrigir` e o prazo vêm da linha do histórico; `motivo`
 * só no recusado (o texto que o aviso já levava); `devolucao` em qualquer cupom que foi devolvido, com o prazo só
 * enquanto devolvido. `foto_caminho`: a foto em uso, que o serviço assina e descarta (nunca sai).
 */
export const respostaCupomDoDono = z.object({
  id: z.int().positive(),
  protocolo: z.string().regex(/^C-[1-9][0-9]*$/),
  status: z.enum(STATUS_DO_CUPOM),
  loja: z.string().max(200).nullable(),
  cnpj: z.string().regex(CNPJ),
  uf: z.string().regex(/^[A-Z]{2}$/),
  emissao: z.string().regex(/^(0[1-9]|1[0-2])\/20[0-9]{2}$/),
  serie: z.string().regex(/^[0-9]{3}$/),
  numero: z.string().regex(/^[0-9]{9}$/),
  enviado_em: tsDoBanco,
  decidido_em: tsDoBanco.nullable(),
  pontos: z.int().nonnegative(),
  pontos_declarados: z.int().nonnegative(),
  pontos_aprovados: z.int().nonnegative().nullable(),
  pontos_creditados: z.int().nonnegative().nullable(),
  corrigido: z.boolean(),
  itens: z
    .array(
      z.object({
        sku: texto(31),
        nome: texto(80),
        embalagem: texto(40),
        qtd: z.int().positive(),
        qtd_aprovada: z.int().nonnegative().nullable(),
        pontos: z.int().nonnegative(),
      }),
    )
    .max(50),
  motivo: z.string().max(200).nullable(),
  devolucao: z
    .object({
      motivo: z.enum(['itens', 'foto', 'outra_nota']),
      texto: texto(200),
      devolvido_em: tsDoBanco,
      corrigido_em: tsDoBanco.nullable(),
      ate: tsDoBanco.nullable(),
    })
    .nullable(),
  pode_reenviar: z.boolean(),
  pode_corrigir: z.boolean(),
  foto_caminho: z.string().max(200).nullable(),
  /**
   * S-26: a correção dos pontos pela equipe (os itens como estão na foto), sem quem corrigiu nem a justificativa.
   * Opcional: antes do `aplicar` da migração o banco não a devolve (o site sobe antes).
   */
  correcao_equipe: z
    .object({
      pontos_antes: z.int().nonnegative(),
      pontos_depois: z.int().nonnegative(),
      em: tsDoBanco,
      itens: z
        .array(
          z.object({
            sku: texto(31),
            nome: texto(80),
            embalagem: texto(40),
            qtd: z.int().positive(),
            pontos: z.int().nonnegative(),
          }),
        )
        .max(50),
    })
    .nullable()
    .optional(),
})

/**
 * Um brinde de `historico_resgates` (S-09): origem, faixa, prazo de postagem e eventos de `redemption_events` em ordem;
 * nada de endereço, hash, idem ou motivo.
 */
export const respostaResgate = z.object({
  id: z.int().positive(),
  protocolo: texto(40),
  origem: z.enum(['faixa', 'pedido']),
  premio: z.object({ nome: texto(80), modelo: texto(80), imagem_path: z.string().max(80).nullish() }),
  faixa_pontos: z.int().positive(),
  em: tsDoBanco,
  status: z.enum(STATUS_DO_RESGATE),
  eventos: z.array(z.object({ status: z.enum(STATUS_DO_RESGATE), em: tsDoBanco })).max(20),
  rastreio: z.string().max(60).nullable(),
  /** S-16: o link de rastreio; ausente no banco ainda sem a rastreio_link (tratado como nulo). */
  rastreio_url: z.string().max(300).nullish(),
  /** resgate_confirmado: ausente no banco ainda sem a migração (tratado como nulo). */
  confirmado_em: tsDoBanco.nullish(),
  prazo_postagem_ate: tsDoBanco.nullable(),
})
export const respostaHistoricoResgates = z.object({ itens: z.array(respostaResgate).max(200) })

/** As faixas do participante (S-09), como na cartela: sem estoque. */
export const respostaPremiosLogado = z.array(respostaFaixa).max(50)

// ── Leitura pública (chave publicável, GRANT de coluna de `anon`) ─────────────────────────────────────────────────

/** Colunas pedidas a `products` (o GRANT de `anon` não tem `qtd_alerta`). */
export const COLUNAS_DOS_PRODUTOS = 'sku, nome, embalagem, pontos, acelerador, ativo, ordem'
/**
 * Colunas pedidas a `reward_products` (o GRANT de `anon` não tem estoque, estado nem `valor_mercado`; S-09), com a
 * descrição e o caminho da foto (brindes_especificacao).
 */
export const COLUNAS_DOS_PREMIOS = 'id, nome, modelo, faixa_pontos, ativo, descricao, imagem_path'
/** As de antes da brindes_especificacao, para o banco que ainda não recebeu a migração. */
export const COLUNAS_DOS_PREMIOS_SEM_ESPECIFICACAO = 'id, nome, modelo, faixa_pontos, ativo'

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
      descricao: texto(1200).nullish(),
      imagem_path: z.string().max(80).nullish(),
    }),
  )
  .max(200)
