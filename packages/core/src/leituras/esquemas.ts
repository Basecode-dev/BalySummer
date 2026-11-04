import { z } from 'zod'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import { decodificarCursor } from './cursor.ts'

/**
 * Entrada e saída das leituras do participante (S-05; CONTRATO-TELAS S2 a S4, A4 a A7, P1, H2 a H4, §1.2). Puro (Zod,
 * a regra da chave e o cursor), para a tela usar os mesmos tipos (`@baly/core/leituras/esquemas`).
 *
 * A saída é montada campo a campo e ainda passa por estes esquemas, que descartam o que não é do contrato: score,
 * sinais, página obrigatória, sinalização, endereço ou motivo interno nunca chegam ao participante (§4.4; contrato §4,
 * regra 7). Campo opcional do contrato (`loja?`, `motivo?`…) sai sempre, como `null` quando não há valor.
 */

export const STATUS_DO_CUPOM = ['em_analise', 'aprovado', 'reprovado', 'estornado'] as const
export type StatusCupom = (typeof STATUS_DO_CUPOM)[number]

/** Estados atuais do banco (DECISOES §4, S8): sem estado de conferência. */
export const STATUS_DO_RESGATE = ['solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'] as const
export type StatusResgate = (typeof STATUS_DO_RESGATE)[number]

export const ESTADOS_DO_PREMIO = ['disponivel', 'ultimas_unidades', 'esgotado'] as const
export type EstadoPremio = (typeof ESTADOS_DO_PREMIO)[number]

export const LIMITE_PADRAO = 20
export const LIMITE_MAXIMO = 200

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Leituras sem parâmetro: qualquer campo (`user_id`, filtro de outro participante…) é `entrada_invalida`. */
export const entradaVazia = z.strictObject({})

const cursor = z
  .string()
  .max(400)
  .transform((texto, ctx) => {
    const posicao = decodificarCursor(texto)
    if (posicao === null) {
      ctx.addIssue({ code: 'custom', message: 'entrada_invalida' })
      return z.NEVER
    }
    return posicao
  })

/** §1.2: `cursor` opaco e `limite` de 1 a 200 (padrão 20). Cursor adulterado → `entrada_invalida`. */
export const entradaLista = z.strictObject({
  cursor: cursor.optional(),
  limite: z.int().min(1).max(LIMITE_MAXIMO).optional(),
})

// ── Saídas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const ts = z.iso.datetime()
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const texto = (maximo: number) => z.string().min(1).max(maximo)
const imagemUrl = z.string().nullable()
const estado = z.enum(ESTADOS_DO_PREMIO)
const statusDoCupom = z.enum(STATUS_DO_CUPOM)
const statusDoResgate = z.enum(STATUS_DO_RESGATE)

/** S3 (`catalogo`): só ativos. `imagem_url` nulo até o upload de imagens (L25). */
export const produtoDoCatalogo = z.object({
  sku: texto(31),
  nome: texto(80),
  embalagem: texto(40),
  pontos: z.int().positive(),
  acelerador: z.boolean(),
  imagem_url: imagemUrl,
  ordem: z.int(),
})
export const saidaCatalogo = z.array(produtoDoCatalogo)

/** S-09: os modelos de documento que a chave aceita (NFC-e 65 e NF-e 55). */
export const MODELOS_DO_DOCUMENTO = ['nfce', 'nfe'] as const

/**
 * S4 (`regras`): a lista fechada de `regras_publicas()`. `max_pontos_cupom` nulo = sem teto (a frase some). S-09:
 * `cadastro_fim` (instante do fim do cadastro, em UTC; a tela mostra 28/02/2027 23:59 em São Paulo),
 * `max_pontos_cpf` (teto da campanha) e `modelos_aceitos`.
 */
export const saidaRegras = z.object({
  max_pontos_cupom: z.int().positive().nullable(),
  max_cupons_dia: z.int().positive(),
  max_fotos_cupom: z.int().positive(),
  foto_max_bytes: z.int().positive(),
  prazo_analise_h: z.int().positive(),
  compras_inicio: dia,
  compras_fim: dia,
  cadastro_fim: ts,
  max_pontos_cpf: z.int().positive(),
  modelos_aceitos: z.array(z.enum(MODELOS_DO_DOCUMENTO)).min(1),
  idade_minima: z.int().positive(),
  suporte_url: z
    .string()
    .max(300)
    .regex(/^https:\/\//)
    .nullable(),
  termos: z.object({ regulamento: texto(40), privacidade: texto(40) }),
})

/** S2 (`premios listar` sem login): o estado, nunca a quantidade. */
export const premioPublico = z.object({
  id: z.int().positive(),
  nome: texto(80),
  modelo: texto(80),
  faixa_pontos: z.int().positive(),
  imagem_url: imagemUrl,
  estado,
})
export const saidaPremiosPublico = z.array(premioPublico)

/** P1 (`premios listar` logado): S2 + `disponivel` em unidades exatas. */
export const saidaPremiosLogado = z.array(premioPublico.extend({ disponivel: z.int().nonnegative() }))

/** A4 a A7 (`cartela`). Saldo pode ficar negativo depois de um estorno (S05-P2). */
export const saidaCartela = z.object({
  disponivel: z.int(),
  acumulado: z.int().nonnegative(),
  em_analise: z.int().nonnegative(),
  usados: z.int().nonnegative(),
  proximo_premio: z
    .object({
      id: z.int().positive(),
      nome: texto(80),
      faixa_pontos: z.int().positive(),
      faltam: z.int().positive(),
      imagem_url: imagemUrl,
    })
    .nullable(),
  premios_liberados: z.object({
    quantidade: z.int().nonnegative(),
    maior: z.object({ id: z.int().positive(), nome: texto(80) }).nullable(),
  }),
  atividade: z
    .array(
      z.object({
        tipo: z.enum(['cupom', 'resgate']),
        status: z.union([statusDoCupom, statusDoResgate]),
        /** Loja (sem CPF), CNPJ formatado ou modelo do prêmio. */
        rotulo: texto(200),
        em: ts,
        /** Com sinal: +N do cupom, 0, −N do resgate. */
        pontos: z.int(),
      }),
    )
    .max(5),
})

/** H2 (`historico cupons`, `cupom ver`). */
export const itemHistoricoCupom = z.object({
  id: z.int().positive(),
  protocolo: z.string().regex(/^C-[1-9][0-9]*$/),
  loja: texto(200).nullable(),
  cnpj: z.string().max(18),
  uf: z.string().regex(/^[A-Z]{2}$/),
  emissao: z.string().regex(/^(0[1-9]|1[0-2])\/20[0-9]{2}$/),
  enviado_em: ts,
  status: statusDoCupom,
  pontos: z.int().nonnegative(),
  corrigido: z.boolean(),
  qtd_total: z.int().nonnegative(),
  itens: z.array(
    z.object({
      sku: texto(31),
      nome: texto(80),
      embalagem: texto(40),
      qtd: z.int().positive(),
      qtd_aprovada: z.int().nonnegative().nullable(),
    }),
  ),
  chave: z.string().regex(REGEX_CHAVE),
  motivo: texto(200).nullable(),
  pode_reenviar: z.boolean(),
  prazo_ate: ts.nullable(),
})
export const saidaHistoricoCupons = z.object({
  itens: z.array(itemHistoricoCupom),
  proximo_cursor: z.string().nullable(),
})

/** H4 (`historico resgates`): `pontos` é o custo; `cancelado` sem o motivo interno. */
export const itemHistoricoResgate = z.object({
  id: z.int().positive(),
  protocolo: texto(40),
  premio: z.object({ nome: texto(80), modelo: texto(80), imagem_url: imagemUrl }),
  pontos: z.int().positive(),
  em: ts,
  status: statusDoResgate,
  eventos: z.array(z.object({ status: statusDoResgate, em: ts })),
  rastreio: texto(60).nullable(),
  cancelado: z.boolean(),
})
export const saidaHistoricoResgates = z.object({
  itens: z.array(itemHistoricoResgate),
  proximo_cursor: z.string().nullable(),
})

export type EntradaLista = z.input<typeof entradaLista>
export type ProdutoDoCatalogo = z.output<typeof produtoDoCatalogo>
export type SaidaRegras = z.output<typeof saidaRegras>
export type PremioPublico = z.output<typeof premioPublico>
export type SaidaPremiosLogado = z.output<typeof saidaPremiosLogado>
export type SaidaCartela = z.output<typeof saidaCartela>
export type ItemHistoricoCupom = z.output<typeof itemHistoricoCupom>
export type SaidaHistoricoCupons = z.output<typeof saidaHistoricoCupons>
export type ItemHistoricoResgate = z.output<typeof itemHistoricoResgate>
export type SaidaHistoricoResgates = z.output<typeof saidaHistoricoResgates>

// `endereco cep` (S-05; CONTRATO-TELAS P3): os esquemas moram em `src/endereco/`.
export { entradaCep, REGEX_CEP, saidaCep, UFS } from '../endereco/esquemas.ts'
export type { EntradaCep, SaidaCep, Uf } from '../endereco/esquemas.ts'
