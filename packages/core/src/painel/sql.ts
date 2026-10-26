import { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { PAPEIS_DA_EQUIPE } from './esquemas.ts'

/**
 * As funções do painel na migração `equipe_painel` (frente B; S-08), todas `service_role`, com `p_actor` +
 * `p_session_id` da `SessaoVerificada` (D34): o `servico()` acrescenta os dois a cada chamada. Papel conferido de novo
 * no banco (`private.papel`): painel e auditoria para leitura e gestão; `visto` e configuração só gestão.
 */
export const FUNCOES_SQL_DO_PAINEL = {
  painel: 'admin_dashboard',
  auditoria: 'audit_list',
  alertaVisto: 'audit_alert_seen',
  configListar: 'settings_list_staff',
  configDefinir: 'set_setting',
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
