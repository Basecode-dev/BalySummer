import { z } from 'zod'
import { REGEX_PROTOCOLO_DO_CUPOM } from '../leituras/esquemas.ts'
import { ok } from '../nucleo/erros.ts'
import { ehLinkDeRastreio } from '../nucleo/link.ts'
import { servico } from '../nucleo/servico.ts'

/**
 * Sino de avisos (S-01; CONTRATO-TELAS A2, A3): lista por cursor (id decrescente) e "marcar como lidas" só até o
 * último aviso que a pessoa viu. O texto do aviso foi gravado pelo banco na criação.
 */

/** Cursor opaco: o id do último aviso da página anterior, em base64url. Adulterado → `entrada_invalida`. */
export function cursorDoId(id: number): string {
  return Buffer.from(`a${String(id)}`).toString('base64url')
}

function idDoCursor(cursor: string): number | null {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(cursor)) return null
  const texto = Buffer.from(cursor, 'base64url').toString('utf8')
  if (!/^a[1-9]\d{0,15}$/.test(texto)) return null
  const id = Number(texto.slice(1))
  return Number.isSafeInteger(id) ? id : null
}

/** Cursor opaco por id (avisos, pedidos LGPD): o id decrescente da página anterior. */
export const esquemaCursor = z
  .string()
  .transform((cursor) => idDoCursor(cursor))
  .refine((id) => id !== null)

export const entradaListarAvisos = z.strictObject({
  cursor: esquemaCursor.optional(),
  limite: z.number().int().min(1).max(50).optional(),
})

export const saidaAvisos = z.object({
  itens: z.array(
    z.object({
      id: z.number().int(),
      // O banco grava tipos além dos do contrato (login_tentativas, senha_alterada, lgpd_pedido…): texto livre aqui.
      tipo: z.string(),
      titulo: z.string(),
      texto: z.string(),
      lida: z.boolean(),
      em: z.string(),
      /** S-16: o link do aviso (a página de rastreio do brinde enviado), só `https://`; sem link, nulo. */
      link: z.string().nullable(),
      /** S-23: o protocolo do cupom do aviso (`C-123`), para o "Ver mais" da tela do cupom; sem cupom, nulo. */
      cupom: z.string().regex(REGEX_PROTOCOLO_DO_CUPOM).nullable(),
    }),
  ),
  proximo_cursor: z.string().nullable(),
  nao_lidas: z.number().int(),
})

const LISTA_DO_BANCO = z.object({
  itens: z.array(
    saidaAvisos.shape.itens.element.extend({
      // Sem a chave (banco antes da rastreio_link) ou fora do formato: nulo (o site nunca mostra um link ruim).
      link: z
        .unknown()
        .optional()
        .transform((link) => (ehLinkDeRastreio(link) ? link : null)),
      // S-23: sem a chave (banco antes da cupom_do_participante) ou fora do formato: nulo (sem "Ver mais").
      cupom: z
        .unknown()
        .optional()
        .transform((cupom) => (typeof cupom === 'string' && REGEX_PROTOCOLO_DO_CUPOM.test(cupom) ? cupom : null)),
    }),
  ),
  proximo_antes_de: z.number().int().nullable(),
  nao_lidas: z.number().int(),
})

/** `avisos listar` (A2). */
export const listar = servico({
  nome: 'avisos.listar',
  entrada: entradaListarAvisos,
  saida: saidaAvisos,
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('notifications_list', {
      p_antes_de: dados.cursor ?? null,
      p_limite: dados.limite ?? 20,
    })
    if (!r.ok) return r
    const lista = LISTA_DO_BANCO.parse(r.dados)
    return ok({
      itens: lista.itens,
      proximo_cursor: lista.proximo_antes_de === null ? null : cursorDoId(lista.proximo_antes_de),
      nao_lidas: lista.nao_lidas,
    })
  },
})

/** `avisos marcar-lidas` (A3): só até `ate_id` (o maior id mostrado); o que chegou depois continua não lido. */
export const marcarLidas = servico({
  nome: 'avisos.marcarLidas',
  entrada: z.strictObject({ ate_id: z.number().int().min(1).optional() }),
  saida: z.object({ marcadas: z.number().int() }),
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('mark_notifications_read', { p_ate_id: dados.ate_id ?? null })
    if (!r.ok) return r
    return ok(z.object({ marcadas: z.number().int() }).parse(r.dados))
  },
})
