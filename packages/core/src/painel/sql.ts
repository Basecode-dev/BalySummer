import { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { PAPEIS_DA_EQUIPE } from './esquemas.ts'
import { saidaResumoCompleto, saidaResumoLogistica } from './resumoEsquemas.ts'

/**
 * As funções do painel na migração `equipe_painel` (frente B; S-08), todas `service_role`, com `p_actor` +
 * `p_session_id` da `SessaoVerificada` (D34): o `servico()` acrescenta os dois a cada chamada. Papel conferido de novo
 * no banco (`private.papel`): painel e auditoria para leitura e gestão; `visto` e configuração só gestão; o resumo
 * (12/11) para os quatro papéis, e a visão sai do papel.
 */
export const FUNCOES_SQL_DO_PAINEL = {
  painel: 'admin_dashboard',
  auditoria: 'audit_list',
  alertaVisto: 'audit_alert_seen',
  configListar: 'settings_list_staff',
  configDefinir: 'set_setting',
  resumo: 'admin_resumo',
} as const

export const ATOR_DO_PAINEL = 'p_actor' as const

const tsDoBanco = z
  .string()
  .refine((valor) => paraTs(valor) !== null)
  .transform((valor) => paraTs(valor) ?? valor)

const contagem = z.int().min(0)

// O que cada função devolve no sucesso. Campos a mais são ignorados: a saída do serviço é montada campo a campo.

/** `admin_dashboard`: `{ok, atualizado_em}` + o instantâneo (`private.painel_snapshot.dados`). */
export const respostaPainel = z.object({
  atualizado_em: tsDoBanco,
  participantes: z.object({ total: contagem, hoje: contagem }),
  cupons: z.object({ na_fila: contagem, aprovados_hoje: contagem, reprovados_hoje: contagem }),
  pontos: z.object({ emitidos: z.int() }),
  resgates: z.object({
    solicitado: contagem,
    aprovado: contagem,
    separado: contagem,
    enviado: contagem,
    entregue: contagem,
    cancelado: contagem,
  }),
  estoque_baixo: z.array(z.object({ premio_id: z.int().positive(), modelo: z.string(), pct_restante: z.number() })),
  alertas_nao_vistos: contagem,
})

/** `audit_list`: autor pelo `admin_roles` (sem papel → "sistema"); `dados` já filtrado pela lista branca da ação. */
export const respostaAuditoria = z.object({
  itens: z.array(
    z.object({
      id: z.int().positive(),
      em: tsDoBanco,
      autor: z.union([
        z.literal('sistema'),
        z.object({ nome: z.string().nullable(), papel: z.enum(PAPEIS_DA_EQUIPE) }),
      ]),
      acao: z.string(),
      alvo: z.string().nullable(),
      dados: z.record(z.string(), z.unknown()).nullable(),
      alerta: z.boolean(),
      visto: z.object({ por: z.string().nullable(), em: tsDoBanco }).nullable(),
    }),
  ),
  proximo_antes_de: z.int().positive().nullable(),
})

export const respostaAlertaVisto = z.object({ id: z.int().positive(), visto_em: tsDoBanco })

export const respostaConfigListar = z.array(
  z.object({
    chave: z.string(),
    valor: z.json(),
    tipo: z.string(),
    aceita_nulo: z.boolean(),
    minimo: z.number().nullable(),
    maximo: z.number().nullable(),
    inteiro: z.boolean().nullable(),
    formato: z.string().nullable(),
    so_migracao: z.boolean(),
    descricao: z.string().nullable(),
    atualizado_em: tsDoBanco.nullable(),
  }),
)

export const respostaConfigDefinir = z.object({ chave: z.string(), antes: z.json(), depois: z.json() })

/** Nenhum valor repetido (dia da série, hora, faixa da fila): o serviço ordena por ele, e repetição seria erro. */
const semRepetir = (valores: readonly (string | number)[]) => new Set(valores).size === valores.length

const comOk = { ok: z.literal(true), atualizado_em: tsDoBanco, noturno_em: tsDoBanco.nullable() }
const serieSemRepetir = (serie: readonly { dia: string }[]) => semRepetir(serie.map((d) => d.dia))
/** S-18: um item por dia de prazo (nulo: o banco sem a migração). */
const prazosSemRepetir = (l: readonly { dias: number }[] | null) => l === null || semRepetir(l.map((d) => d.dias))

/**
 * `admin_resumo` (12/11): `{ok: true}` + a visão do papel, já na forma do contrato. Ao contrário das outras, esta
 * resposta é **estrita** (os esquemas do contrato são `strictObject`): como tudo é agregado e a tela lê a forma
 * inteira, campo que o contrato não conhece é desencontro entre banco e núcleo, e vira `erro_interno` em vez de sumir
 * calado. Só os horários do jsonb (`…123456+00:00`) são convertidos para ISO em UTC.
 */
export const respostaResumo = z.discriminatedUnion('visao', [
  saidaResumoCompleto.extend({
    ...comOk,
    serie: saidaResumoCompleto.shape.serie.refine(serieSemRepetir),
    fila: saidaResumoCompleto.shape.fila.extend({
      mais_antigo_em: tsDoBanco.nullable(),
      por_idade: saidaResumoCompleto.shape.fila.shape.por_idade.refine((l) => semRepetir(l.map((f) => f.faixa))),
      por_dia: saidaResumoCompleto.shape.fila.shape.por_dia.refine(
        (l) => l === null || semRepetir(l.map((d) => d.dias_uteis)),
      ),
    }),
    horarios: saidaResumoCompleto.shape.horarios.refine((l) => semRepetir(l.map((h) => h.hora))),
    prazos_por_dia: saidaResumoCompleto.shape.prazos_por_dia.refine(prazosSemRepetir),
  }),
  saidaResumoLogistica.extend({
    ...comOk,
    serie: saidaResumoLogistica.shape.serie.refine(serieSemRepetir),
    prazos_por_dia: saidaResumoLogistica.shape.prazos_por_dia.refine(prazosSemRepetir),
  }),
])
export type RespostaResumo = z.output<typeof respostaResumo>
