import { z } from 'zod'

/**
 * Contrato da tela "Resumo" (12/11/2026, pedido do colega, decisões do responsável): indicadores e séries agregados,
 * sem dado pessoal. Duas visões, decididas no banco pelo papel de quem pede:
 *
 * - `completa` (auditor, gestão e leitura veem a mesma coisa): hoje, totais, série da campanha (S-18; antes, 30 dias),
 *   fila e a referência
 *   interna de análise (10 dias úteis: o regulamento vs3 não tem mais prazo de validação, 4.3), análise da equipe,
 *   participantes por UF, pontos por faixa, funil,
 *   produtos mais citados, horários de envio, lojas por UF, NFC-e × NF-e, brindes por faixa e prazos de postagem;
 * - `logistica`: só o que é da logística (pedidos por situação, brindes por faixa com o estoque, prazos de postagem e a
 *   série de confirmações, envios e entregas).
 *
 * Origem dos números (regra 10 e skill escala-e-carga: nada de varrer tabela grande por visita): o que é "agora" (hoje,
 * fila, brindes por faixa, prazos) vem de um instantâneo recalculado no máximo a cada 60 s (`atualizado_em`); o resto
 * (dias fechados, distribuições, funil, totais até ontem) vem do cálculo da madrugada (`noturno_em`, nulo até o 1º).
 * Puro (só Zod), para a tela importar os tipos.
 */

const ts = z.string()
const contagem = z.int().min(0)
const dia = z.iso.date()
const UF = z.string().regex(/^[A-Z]{2}$/)
/** Percentual de 0 a 100, com até 1 casa (nulo sem base para calcular). */
const pct = z.number().min(0).max(100).nullable()

export const entradaResumo = z.strictObject({})

/** Faixas de idade da fila, em dias úteis desde o envio (10 dias úteis é a referência interna da análise). */
export const IDADES_DA_FILA = ['0-1', '2-3', '4-5', '6-10', 'mais_de_10'] as const

const brindePorFaixa = z.strictObject({
  premio_id: z.int().positive(),
  nome: z.string(),
  modelo: z.string(),
  faixa_pontos: z.int().positive(),
  ativo: z.boolean(),
  /** Concedido, aguardando endereço e celular no perfil (S-12, regulamento vs3). */
  disponivel: contagem,
  /** Liberado para a entrega, em conferência (auditor ou gestão). */
  em_conferencia: contagem,
  /** Com a logística: aprovado e separado. */
  com_logistica: contagem,
  enviados: contagem,
  entregues: contagem,
  cancelados: contagem,
  estoque_total: contagem,
  /** `estoque_total − reservado`; negativo quando há mais concessões que unidades. */
  estoque_restante: z.int(),
  /**
   * S-13 (estoque_por_modelo): faixa de ioiô com estoque comum, por modelo; aí o total e o restante são os do estoque
   * comum. Com padrão (falso) para o banco sem a migração. Faltava aqui e o Resumo caía de 23/11 a 25/11.
   */
  por_modelo: z.boolean().default(false),
})

/** Prazo de postagem (30 dias da confirmação) dos pedidos que ainda dependem da equipe (solicitado, aprovado, separado). */
const prazos = z.strictObject({
  em_dia: contagem,
  ate_7_dias: contagem,
  ate_3_dias: contagem,
  atrasados: contagem,
})

/**
 * S-18 (26/11, dias únicos no lugar das faixas): os mesmos pedidos de `prazos`, um item por dia, do mais atrasado ao
 * prazo mais longe, com os dias sem pedido. `dias` são corridos, como o prazo do regulamento (9.2) e a barra da tela de
 * Entregas: os que faltam (o de hoje conta, `ceil`), negativo depois do prazo. Nulo no banco sem a migração
 * `resumo_dia_a_dia` (o site sobe antes do `aplicar`): a tela usa as faixas.
 */
const prazosPorDia = z
  .array(z.strictObject({ dias: z.int(), total: contagem }))
  .max(400)
  .nullable()
  .default(null)

/**
 * S-18: a fila por idade em **dias úteis** (de segunda a sexta, sem feriados), um item por dia, de 0 até o cupom mais
 * antigo, com os dias sem cupom. Nulo no banco sem a migração: a tela usa as faixas (`por_idade`).
 */
const filaPorDia = z
  .array(z.strictObject({ dias_uteis: z.int().min(0), total: contagem }))
  .max(400)
  .nullable()
  .default(null)

/** S-18: a série cobre a campanha inteira (até 200 dias fechados) e hoje; antes, 30 dias. */
export const DIAS_DA_SERIE = 201

const hojeCompleto = z.strictObject({
  cadastros: contagem,
  cupons_enviados: contagem,
  cupons_aprovados: contagem,
  cupons_recusados: contagem,
  pontos_creditados: contagem,
  brindes_concedidos: contagem,
  /** S-12: brindes liberados para a entrega (o nome do campo é do banco, de quando o participante confirmava). */
  resgates_confirmados: contagem,
  resgates_enviados: contagem,
  resgates_entregues: contagem,
})

const diaCompleto = hojeCompleto.extend({ dia })

export const saidaResumoCompleto = z.strictObject({
  visao: z.literal('completa'),
  /** Instantâneo do "agora" (no máximo 60 s). */
  atualizado_em: ts,
  /** Cálculo da madrugada (dias fechados, distribuições e totais até ontem); nulo antes do primeiro. */
  noturno_em: ts.nullable(),
  hoje: hojeCompleto,
  /** Do início da campanha até agora (totais da madrugada + hoje). */
  totais: z.strictObject({
    participantes: contagem,
    participantes_com_cupom: contagem,
    cupons_enviados: contagem,
    cupons_aprovados: contagem,
    cupons_recusados: contagem,
    pontos_creditados: contagem,
    brindes_concedidos: contagem,
    brindes_entregues: contagem,
  }),
  /**
   * Os dias fechados desde o primeiro com dado (no mínimo 30; S-18) e hoje (parcial), do mais antigo para o mais novo.
   */
  serie: z.array(diaCompleto).max(DIAS_DA_SERIE),
  fila: z.strictObject({
    total: contagem,
    mais_antigo_em: ts.nullable(),
    por_idade: z
      .array(z.strictObject({ faixa: z.enum(IDADES_DA_FILA), total: contagem }))
      .length(IDADES_DA_FILA.length),
    /** S-18: um item por dia útil, de 0 até o cupom mais antigo. */
    por_dia: filaPorDia,
    /** Em análise há mais de 10 dias úteis (acima da referência interna; o regulamento vs3 não tem prazo). */
    fora_do_prazo: contagem,
  }),
  /** Decisões dos últimos 7 dias (até ontem). */
  analise: z.strictObject({
    decisoes_7d: contagem,
    taxa_aprovacao_7d: pct,
    /** Do envio à decisão, em horas (com 1 casa). */
    mediana_horas_7d: z.number().min(0).nullable(),
    p90_horas_7d: z.number().min(0).nullable(),
  }),
  /** Decisões por pessoa da equipe nos últimos 7 dias (até ontem). Nome da equipe, nunca de participante. */
  equipe_7d: z
    .array(
      z.strictObject({
        nome: z.string(),
        papel: z.enum(['auditor', 'logistica', 'gestao', 'leitura']),
        aprovados: contagem,
        recusados: contagem,
      }),
    )
    .max(50),
  /** Participantes pela UF do DDD do celular (nula: sem celular). */
  participantes_por_uf: z.array(z.strictObject({ uf: UF.nullable(), total: contagem })).max(28),
  /** Participantes por faixa de pontos acumulados; as faixas seguem as faixas de brinde ativas. */
  pontos_por_faixa: z
    .array(z.strictObject({ de: contagem, ate: contagem.nullable(), participantes: contagem }))
    .max(12),
  funil: z.strictObject({
    cadastros: contagem,
    com_cupom: contagem,
    com_aprovado: contagem,
    atingiram_faixa: contagem,
    confirmaram_resgate: contagem,
    receberam_brinde: contagem,
  }),
  /** Os 10 produtos mais citados nos cupons aprovados (quantidade de embalagens). */
  produtos: z
    .array(
      z.strictObject({
        sku: z.string(),
        nome: z.string(),
        embalagem: z.string().nullable(),
        quantidade: contagem,
        cupons: contagem,
      }),
    )
    .max(10),
  /** Cupons enviados por hora do dia (São Paulo), nos últimos 30 dias: sempre as 24 horas, de 0 a 23. */
  horarios: z.array(z.strictObject({ hora: z.int().min(0).max(23), cupons: contagem })).length(24),
  /** Cupons aprovados pela UF da loja (emitente). */
  lojas_por_uf: z.array(z.strictObject({ uf: UF, cupons: contagem })).max(27),
  /** Cupons aprovados por tipo de documento. */
  documentos: z.strictObject({ nfce: contagem, nfe: contagem }),
  brindes_por_faixa: z.array(brindePorFaixa).max(50),
  prazos,
  prazos_por_dia: prazosPorDia,
})

export const saidaResumoLogistica = z.strictObject({
  visao: z.literal('logistica'),
  atualizado_em: ts,
  noturno_em: ts.nullable(),
  hoje: z.strictObject({ resgates_confirmados: contagem, resgates_enviados: contagem, resgates_entregues: contagem }),
  serie: z
    .array(
      z.strictObject({
        dia,
        resgates_confirmados: contagem,
        resgates_enviados: contagem,
        resgates_entregues: contagem,
      }),
    )
    .max(DIAS_DA_SERIE),
  /** Pedidos por situação, agora. */
  pedidos: z.strictObject({
    em_conferencia: contagem,
    aprovado: contagem,
    separado: contagem,
    enviado: contagem,
    entregue: contagem,
  }),
  brindes_por_faixa: z.array(brindePorFaixa).max(50),
  prazos,
  prazos_por_dia: prazosPorDia,
})

export const saidaResumo = z.discriminatedUnion('visao', [saidaResumoCompleto, saidaResumoLogistica])
export type SaidaResumo = z.output<typeof saidaResumo>
export type SaidaResumoCompleto = z.output<typeof saidaResumoCompleto>
export type SaidaResumoLogistica = z.output<typeof saidaResumoLogistica>
