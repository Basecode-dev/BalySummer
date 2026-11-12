import { z } from 'zod'

/**
 * Entrada e saída dos serviços do painel da gestão (S-08; CONTRATO-TELAS D1, D5–D7, U1–U3; DECISOES-DIA-0 §4.2 S9).
 * Puro (só Zod e as APIs da web), para a tela pré-validar com o mesmo esquema (`@baly/core/painel/esquemas`).
 *
 * Do cliente vêm só período, cursor, limite, `alertas`, `pendentes`, id do alerta, chave e valor da configuração.
 * Papel, ator, nome do autor, horários, contagens e IP nunca vêm (campo a mais é `entrada_invalida`).
 */

export const ESTADOS_DO_RESGATE = ['solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'] as const
export const PAPEIS_DA_EQUIPE = ['auditor', 'logistica', 'gestao', 'leitura'] as const
export const LIMITE_PADRAO_DA_AUDITORIA = 20
export const LIMITE_MAXIMO_DA_AUDITORIA = 200

// ── Cursor opaco da auditoria (keyset por id decrescente) ──────────────────────────────────────────────────────────

const PREFIXO_DO_CURSOR = 'u'
const BASE64URL = /^[A-Za-z0-9_-]{1,32}$/

// base64url com btoa/atob: o esquema também roda no navegador, sem `Buffer`. O texto é só ASCII (`u123`).
export function cursorDaAuditoria(id: number): string {
  return btoa(`${PREFIXO_DO_CURSOR}${String(id)}`)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function idDoCursor(cursor: string): number | null {
  if (!BASE64URL.test(cursor)) return null
  let texto: string
  try {
    const base64 = cursor.replace(/-/g, '+').replace(/_/g, '/')
    texto = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  } catch {
    return null
  }
  if (!/^u[1-9]\d{0,15}$/.test(texto)) return null
  const id = Number(texto.slice(1))
  // Só a forma que este módulo produz: nada de padding, espaço ou zero à esquerda.
  return Number.isSafeInteger(id) && cursorDaAuditoria(id) === cursor ? id : null
}

const cursor = z
  .string()
  .transform((valor) => idDoCursor(valor))
  .refine((id) => id !== null)

/** Dia no fuso de São Paulo (`AAAA-MM-DD`), conferido como data de verdade. */
const dia = z.iso.date()

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** D1/D5/D6/D7. */
export const entradaPainel = z.strictObject({})

/** U1/U2: período em dias inteiros (`de ≤ ate`); `pendentes` só com `alertas`; cursor opaco; limite de 1 a 200. */
export const entradaAuditoria = z
  .strictObject({
    de: dia.optional(),
    ate: dia.optional(),
    alertas: z.boolean().optional(),
    pendentes: z.boolean().optional(),
    cursor: cursor.optional(),
    limite: z.int().min(1).max(LIMITE_MAXIMO_DA_AUDITORIA).optional(),
  })
  .refine((d) => d.de === undefined || d.ate === undefined || d.de <= d.ate, { path: ['ate'] })
  .refine((d) => d.pendentes !== true || d.alertas === true, { path: ['pendentes'] })

/** U3. */
export const entradaAlertaVisto = z.strictObject({ id: z.int().positive().max(Number.MAX_SAFE_INTEGER) })

/** `admin config listar` (pode cair). */
export const entradaConfigListar = z.strictObject({})

/** Chave de `settings` (S-08): minúsculas, números e `_`. O banco confere se existe e se pode mudar. */
export const REGEX_CHAVE_DO_PARAMETRO = /^[a-z][a-z0-9_]{0,59}$/

/** `admin config definir`: o valor é JSON (o banco confere tipo, faixa e formato antes do UPDATE). */
export const entradaConfigDefinir = z.strictObject({
  chave: z.string().regex(REGEX_CHAVE_DO_PARAMETRO),
  valor: z.json(),
})

// ── Saídas (o que não estiver aqui não sai do serviço) ─────────────────────────────────────────────────────────────

/** ISO 8601 em UTC (contrato §1.1): o serviço converte o `timestamptz` do banco antes de devolver. */
const ts = z.iso.datetime()
const contagem = z.int().min(0)

/** D1 + D5: só agregados, nenhum id de pessoa nem dado pessoal. */
export const saidaPainel = z.strictObject({
  atualizado_em: ts,
  participantes: z.strictObject({ total: contagem, hoje: contagem }),
  cupons: z.strictObject({ na_fila: contagem, aprovados_hoje: contagem, reprovados_hoje: contagem }),
  pontos: z.strictObject({ emitidos: z.int() }),
  resgates: z.strictObject({
    solicitado: contagem,
    aprovado: contagem,
    separado: contagem,
    enviado: contagem,
    entregue: contagem,
    cancelado: contagem,
  }),
  estoque_baixo: z
    .array(z.strictObject({ premio_id: z.int().positive(), modelo: z.string(), pct_restante: z.number().min(0) }))
    .max(4),
  alertas_nao_vistos: contagem,
})

const autor = z.union([z.literal('sistema'), z.strictObject({ nome: z.string(), papel: z.enum(PAPEIS_DA_EQUIPE) })])

/** Um registro de U1/U2. `dados`: só as chaves da lista branca da ação, sem dado pessoal. */
export const saidaItemDaAuditoria = z.strictObject({
  id: z.int().positive(),
  em: ts,
  autor,
  acao: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/),
  alvo: z.string().nullable(),
  dados: z.record(z.string(), z.unknown()),
  alerta: z.boolean(),
  /** U2: quem viu (nome abreviado; nulo se a pessoa não tem nome cadastrado) e quando. Nulo = não visto. */
  visto: z.strictObject({ por: z.string().nullable(), em: ts }).nullable(),
})

export const saidaAuditoria = z.strictObject({
  itens: z.array(saidaItemDaAuditoria).max(LIMITE_MAXIMO_DA_AUDITORIA),
  proximo_cursor: z.string().nullable(),
})

export const saidaAlertaVisto = z.strictObject({ id: z.int().positive(), visto_em: ts })

export const saidaParametro = z.strictObject({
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
  atualizado_em: ts.nullable(),
})

export const saidaConfigListar = z.strictObject({ itens: z.array(saidaParametro) })

export const saidaConfigDefinir = z.strictObject({ chave: z.string(), antes: z.json(), depois: z.json() })

export type EntradaAuditoria = z.input<typeof entradaAuditoria>
export type SaidaPainel = z.output<typeof saidaPainel>
export type SaidaAuditoria = z.output<typeof saidaAuditoria>
export type ItemDaAuditoria = z.output<typeof saidaItemDaAuditoria>
export type SaidaAlertaVisto = z.output<typeof saidaAlertaVisto>
export type SaidaConfigListar = z.output<typeof saidaConfigListar>
export type SaidaConfigDefinir = z.output<typeof saidaConfigDefinir>
export type Parametro = z.output<typeof saidaParametro>

// Tela "Resumo" (12/11): o contrato fica em arquivo próprio.
export * from './resumoEsquemas.ts'
