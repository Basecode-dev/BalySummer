import { z } from 'zod'
import { REGEX_CHAVE } from '../nfce/chave.ts'

/**
 * Entrada e saída dos serviços do cupom (S-03, S-04; CONTRATO-TELAS K1 a K14). Puro (só Zod e a regra da chave), para
 * a tela pré-validar com o mesmo esquema sem levar código de servidor (`@baly/core/cupom/esquemas`).
 *
 * Entradas estritas: campo a mais (`user_id`, pontos, status, URL, caminho, `qr_texto`…) é `entrada_invalida`. O que
 * nunca vem do cliente simplesmente não existe aqui; o `turnstile` do `cupom url` é separado pelo `servico()`.
 */

/** Teto da forma (L08; até 3 fotos na A4). O banco confere o `max_fotos_cupom` vigente (1 na abertura). */
export const MAX_FOTOS_POR_CUPOM = 3
export const MAX_ITENS_POR_CUPOM = 50
export const QTD_MAXIMA_POR_ITEM = 99
export const REGEX_SKU = /^[a-z][a-z0-9_]{1,30}$/
/** `C-123` ou `123`; até 15 dígitos (cabe com folga num inteiro seguro do JavaScript). */
export const REGEX_PROTOCOLO = /^(?:C-)?([1-9][0-9]{0,14})$/

/**
 * A chave como foi digitada (com espaços, minúsculas): o serviço normaliza (`normalizarChave`) e confere o formato
 * depois, devolvendo `chave_formato` como o banco devolveria. Só o tamanho é barrado aqui.
 */
const chaveDigitada = z.string().max(100, { error: 'chave_formato' })

/** O banco gera uuid em minúsculas; o caminho `{uid}/{uuid}.jpg` é comparado com ele. */
const uuidDoCliente = z.uuid().transform((valor) => valor.toLowerCase())

const semRepeticao = (lista: readonly string[]): boolean => new Set(lista).size === lista.length

const fotos = z.array(uuidDoCliente).min(1).max(MAX_FOTOS_POR_CUPOM).refine(semRepeticao, { error: 'entrada_invalida' })

const item = z.strictObject({
  sku: z.string().regex(REGEX_SKU),
  qtd: z.int().min(1).max(QTD_MAXIMA_POR_ITEM),
})

const itens = z
  .array(item)
  .min(1)
  .max(MAX_ITENS_POR_CUPOM)
  .refine((lista) => semRepeticao(lista.map(({ sku }) => sku)), { error: 'entrada_invalida' })

const protocolo = z.union([
  z.int().positive(),
  z
    .string()
    .regex(REGEX_PROTOCOLO)
    .transform((texto) => Number(texto.replace(/^C-/, ''))),
])

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** K1/K2: só a chave. O QR é lido no aparelho por `lerQr`; o texto e a URL do QR nunca chegam ao servidor (§4.4). */
export const entradaChecarChave = z.strictObject({ chave: chaveDigitada })

/** K7: nada além do `turnstile` (que o `servico()` separa antes do esquema). */
export const entradaPedirUpload = z.strictObject({})

/** K9: só o `foto_id` devolvido pelo `cupom url`. */
export const entradaProcessarFoto = z.strictObject({ foto_id: uuidDoCliente })

/** K13: chave, fotos e itens (SKU e quantidade). Pontos, teto, status e sinais saem do banco. */
export const entradaEnviarCupom = z.strictObject({ chave: chaveDigitada, fotos, itens, idem: uuidDoCliente })

/** K6: pelo protocolo, só foto nova. Chave, itens e pontos são copiados do primeiro envio pelo banco. */
export const entradaReenviarCupom = z.strictObject({ protocolo, fotos, idem: uuidDoCliente })

/**
 * S-14: o cupom devolvido para correção, pelo protocolo. Os itens são todos os do cupom (como no envio: os pontos saem
 * do catálogo, no banco); a foto nova é opcional (lista vazia = fica a foto do envio).
 */
export const entradaCorrigirCupom = z.strictObject({
  protocolo,
  itens,
  fotos: z.array(uuidDoCliente).max(MAX_FOTOS_POR_CUPOM).refine(semRepeticao, { error: 'entrada_invalida' }),
  idem: uuidDoCliente,
})

/** `cupom ver` (H2): um cupom do histórico, pelo protocolo (`C-123` ou `123`). */
export const entradaVerCupom = z.strictObject({ id: protocolo })

// ── Saídas (o que não estiver aqui não sai do serviço) ─────────────────────────────────────────────────────────────

const ts = z.iso.datetime()

/**
 * K3. `loja`: razão social sem a sequência de CPF do MEI; sem nome conhecido, `null` e a tela mostra o CNPJ.
 * `modelo`: 65 (NFC-e) ou 55 (NF-e, S-09).
 */
export const saidaChecarChave = z.object({
  chave: z.string().regex(REGEX_CHAVE),
  uf: z.string().regex(/^[A-Z]{2}$/),
  cnpj: z.string().max(18),
  loja: z.string().nullable(),
  cidade: z.string().nullable(),
  emissao: z.string().regex(/^(0[1-9]|1[0-2])\/20[0-9]{2}$/),
  modelo: z.union([z.literal(65), z.literal(55)]),
})

/** K7. A `url_upload` é de uso único e só serve ao PUT do arquivo: a CLI não a imprime. */
export const saidaPedirUpload = z.object({
  foto_id: z.uuid(),
  url_upload: z.url(),
  max_bytes: z.int().positive(),
  tipo: z.literal('image/jpeg'),
  expira_em: ts,
})

/** K9. */
export const saidaProcessarFoto = z.object({
  foto_id: z.uuid(),
  bytes_final: z.int().positive(),
  metadados_removidos: z.literal(true),
})

/** K13/K6 → K14. Nunca score, sinais, sinalização nem página obrigatória (§4.4). */
export const saidaEnvio = z.object({
  id: z.int().positive(),
  protocolo: z.string().regex(/^C-[1-9][0-9]*$/),
  pontos: z.int().nonnegative(),
  status: z.literal('em_analise'),
  prazo_ate: ts,
})

export type EntradaChecarChave = z.input<typeof entradaChecarChave>
export type EntradaProcessarFoto = z.input<typeof entradaProcessarFoto>
export type EntradaEnviarCupom = z.input<typeof entradaEnviarCupom>
export type EntradaReenviarCupom = z.input<typeof entradaReenviarCupom>
export type EntradaCorrigirCupom = z.input<typeof entradaCorrigirCupom>
export type SaidaChecarChave = z.output<typeof saidaChecarChave>
export type SaidaPedirUpload = z.output<typeof saidaPedirUpload>
export type SaidaProcessarFoto = z.output<typeof saidaProcessarFoto>
export type SaidaEnvio = z.output<typeof saidaEnvio>
