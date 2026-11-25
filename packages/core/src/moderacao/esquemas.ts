import { z } from 'zod'
import { REGEX_SKU } from '../cupom/esquemas.ts'

/**
 * Entrada e saída dos serviços da moderação (S-06; CONTRATO-TELAS M1 a M13 e M16). Puro (só Zod), para a tela
 * pré-validar com o mesmo esquema (`@baly/core/moderacao/esquemas`).
 *
 * Entradas estritas: do cliente vêm só id ou protocolo do cupom, motivo do "abrir", sinal do filtro, decisão, motivo
 * de reprovação, itens corrigidos, resultado da página oficial e `foto_id`. Ator, pontos, status, score, sinais,
 * página obrigatória, horários, caminho ou URL da foto e endereço da página oficial nunca vêm (campo a mais é
 * `entrada_invalida`).
 */

/** Os 7 sinais do S7 e o interno `conta_sinalizada` (§4.4), na ordem da tabela do contrato §1.3. */
export const SINAIS = [
  'muitos_itens',
  'pontos_altos',
  'foto_repetida',
  'chave_ja_tentada',
  'conta_nova',
  'mesma_loja_repetida',
  'aparelho_compartilhado',
  'conta_sinalizada',
] as const
export type CodigoSinal = (typeof SINAIS)[number]

/** Resultado da página oficial da nota (S3; L12). */
export const PAGINAS = ['confere', 'diverge', 'nao_consegui'] as const
export type ResultadoPagina = (typeof PAGINAS)[number]

export const SITUACOES_DA_CONTA = ['ativo', 'sinalizado', 'bloqueado'] as const
export const LIGACOES = ['aparelho', 'endereco'] as const
/** S-14 (25/11): `devolvido` = devolvido ao participante para correção (fora da fila, sem pontos). */
export const STATUS_DO_CUPOM = ['em_analise', 'aprovado', 'reprovado', 'estornado', 'devolvido'] as const

/**
 * S-14: os motivos da devolução para correção (lista fechada; sem texto livre). O texto é o que o participante vê no
 * sino e no histórico, igual ao de `private.texto_da_devolucao` (migração `devolver_para_correcao`).
 */
export const MOTIVOS_DA_DEVOLUCAO = ['itens', 'foto', 'outra_nota'] as const
export type MotivoDaDevolucao = (typeof MOTIVOS_DA_DEVOLUCAO)[number]
export const TEXTOS_DA_DEVOLUCAO = {
  itens: 'Os itens não conferem com o cupom.',
  foto: 'A foto está ilegível ou cortada.',
  outra_nota: 'A foto é de outra nota.',
} as const satisfies Record<MotivoDaDevolucao, string>

/** Motivo do "abrir por protocolo": texto livre de 10 a 200 caracteres (S4), conferido também no banco. */
export const MOTIVO_MINIMO = 10
export const MOTIVO_MAXIMO = 200
/** `C-123`: o protocolo que o participante e a equipe veem. Até 12 dígitos (S-06). */
export const REGEX_PROTOCOLO_DO_CUPOM = /^C-([1-9][0-9]{0,11})$/
export const LIMITE_PADRAO_DA_FICHA = 20

export function protocoloDoCupom(id: number): string {
  return `C-${String(id)}`
}

const idDoCupom = z.int().positive()

const protocolo = z
  .string()
  .regex(REGEX_PROTOCOLO_DO_CUPOM)
  .transform((texto) => Number(texto.slice(2)))

const fotoId = z.uuid().transform((valor) => valor.toLowerCase())

const semRepeticao = (lista: readonly string[]): boolean => new Set(lista).size === lista.length

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** M1. */
export const entradaFila = z.strictObject({})

/** M2: filtro opcional por sinal; o sorteio entre os 10 primeiros continua dentro do filtro. */
/** M2. `mais_antigo` (P-324, 19/11): o botão "Pegar o mais antigo", no lugar do sorteio por risco. */
export const entradaProximo = z.strictObject({ sinal: z.enum(SINAIS).optional(), mais_antigo: z.boolean().optional() })

/** M3. A tela e a CLI mostram o aviso "Não escreva dados pessoais no motivo." (`textosDaModeracao.aviso_motivo`). */
export const entradaAbrir = z.strictObject({
  protocolo,
  motivo: z
    .string({ error: 'motivo_obrigatorio' })
    .trim()
    .min(MOTIVO_MINIMO, { error: 'motivo_obrigatorio' })
    .max(MOTIVO_MAXIMO, { error: 'motivo_obrigatorio' }),
})

/** M4 a M8. */
export const entradaVer = z.strictObject({ id: idDoCupom })

/** S-14: devolver ao participante o cupom reservado (auditor e gestão), com um motivo da lista. */
export const entradaDevolver = z.strictObject({ id: idDoCupom, motivo: z.enum(MOTIVOS_DA_DEVOLUCAO) })

/**
 * S-14: a gestão devolve um cupom já recusado, pelo protocolo, com o motivo da lista e uma justificativa de 10 a 200
 * caracteres (guardada fora da auditoria; a tela mostra "Não escreva dados pessoais").
 */
export const entradaDevolverRecusado = z.strictObject({
  protocolo,
  motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
  justificativa: z
    .string({ error: 'motivo_obrigatorio' })
    .trim()
    .min(MOTIVO_MINIMO, { error: 'motivo_obrigatorio' })
    .max(MOTIVO_MAXIMO, { error: 'motivo_obrigatorio' }),
})

/** M5: uma foto do cupom reservado, pedida de novo a cada exibição. */
export const entradaFoto = z.strictObject({ id: idDoCupom, foto_id: fotoId })

/** M16: só com o cupom do protocolo reservado pelo auditor. O cursor é dos cupons do participante. */
export const entradaFicha = z.strictObject({
  protocolo,
  cursor: z.string().max(64).optional(),
  limite: z.int().min(1).max(200).optional(),
})

/** M11. */
export const entradaMotivos = z.strictObject({})

const itemCorrigido = z.strictObject({
  sku: z.string().regex(REGEX_SKU),
  qtd_aprovada: z.int().min(0).max(99),
})

/**
 * M9 a M12: uma decisão só, com o resultado da página ligado a ela (§4.5): `confere` só com aprovar ou corrigir,
 * `diverge` só com reprovar, `nao_consegui` só com liberar (adiar). Aprovar com `diverge` é `entrada_invalida` (M9).
 */
export const entradaDecidir = z.discriminatedUnion('decisao', [
  z.strictObject({ id: idDoCupom, decisao: z.literal('aprovar'), pagina: z.literal('confere').optional() }),
  z.strictObject({
    id: idDoCupom,
    decisao: z.literal('corrigir'),
    itens: z
      .array(itemCorrigido)
      .min(1)
      .max(50)
      .refine((lista) => semRepeticao(lista.map(({ sku }) => sku)), { error: 'correcao_invalida' }),
    pagina: z.literal('confere').optional(),
  }),
  z.strictObject({
    id: idDoCupom,
    decisao: z.literal('reprovar'),
    motivo_id: z.int({ error: 'motivo_obrigatorio' }).positive({ error: 'motivo_obrigatorio' }).max(32_767),
    pagina: z.literal('diverge').optional(),
  }),
  z.strictObject({ id: idDoCupom, decisao: z.literal('liberar'), pagina: z.literal('nao_consegui').optional() }),
])

// ── Saídas (coluna "Recebe" do contrato; o que não estiver aqui não sai) ──────────────────────────────────────────

const ts = z.string()
const contagem = z.int().min(0)

/** M1: só agregados, sem dado pessoal nem id alheio. */
export const saidaFila = z.object({
  total: contagem,
  por_sinal: z.array(z.object({ sinal: z.enum(SINAIS), quantidade: contagem })),
  mais_antigo_em: ts.nullable(),
})

/** M2 e M3. */
export const saidaReserva = z.object({ id: idDoCupom, protocolo: z.string(), reservado_ate: ts })

const parametroDoSinal = z.union([z.number(), z.boolean(), z.string()])

/** M4, M6, M7 e M8. Nunca: `*_enc`, caminho da foto, `qr_url`, e-mail, celular, endereço, aparelho, IP. */
export const saidaVer = z.object({
  id: idDoCupom,
  protocolo: z.string(),
  enviado_em: ts,
  emissao: z.string(),
  chave: z.string(),
  /** S-09 (frente R1): NFC-e (65) ou NF-e (55), lido da chave; a `pagina.url` do banco já é a do modelo. */
  modelo: z.enum(['nfce', 'nfe']),
  reenvio_de: z.string().nullable(),
  participante: z.object({
    nome: z.string(),
    cpf: z.string(),
    uf: z.string().nullable(),
    conta_dias: contagem,
    email_confirmado_dias: contagem,
    cupons_aprovados: contagem,
  }),
  loja: z.object({ cnpj: z.string(), nome: z.string().nullable(), cidade: z.string().nullable(), uf: z.string() }),
  risco: z.int().min(0).max(100),
  reservado_ate: ts,
  itens: z.array(
    z.object({
      sku: z.string(),
      nome: z.string(),
      embalagem: z.string(),
      qtd: contagem,
      pontos_unit: contagem,
      pontos: contagem,
      acima_limite: z.boolean(),
    }),
  ),
  pontos_declarados: contagem,
  teto: z.object({ de: contagem, para: contagem }).nullable(),
  fotos: z.array(z.object({ foto_id: z.string(), ordem: contagem })),
  sinais: z.array(
    z.object({
      codigo: z.enum(SINAIS),
      gravidade: z.enum(['alerta', 'info']),
      params: z.record(z.string(), parametroDoSinal),
    }),
  ),
  pagina: z.object({ obrigatoria: z.boolean(), url: z.string().nullable() }),
  /** S-14: corrigido pelo participante depois de devolvido (os itens e pontos de antes e se veio foto nova). */
  correcao: z
    .object({
      motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
      devolvido_em: ts,
      corrigido_em: ts,
      pontos_antes: contagem,
      foto_nova: z.boolean(),
      itens_antes: z.array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), qtd: contagem })),
    })
    .nullable(),
})

/** S-14: a devolução feita (o participante foi avisado no sino). */
export const saidaDevolucao = z.object({ id: idDoCupom, protocolo: z.string(), status: z.literal('devolvido') })

/** M5: a URL de 60 s fica no objeto do serviço; a CLI nunca a imprime. */
export const saidaFoto = z.object({ url: z.url({ protocol: /^https?$/ }), expira_em: ts })

/** M16. Nunca traz nome completo, CPF completo, e-mail, celular nem endereço. */
export const saidaFicha = z.object({
  participante: z.object({
    nome: z.string(),
    cpf: z.string(),
    /** ficha_contato (10/11): completos, para a equipe falar com a pessoa; `null` = não cadastrado. */
    email: z.string().nullable(),
    celular: z.string().nullable(),
    conta_dias: contagem,
    situacao: z.enum(SITUACOES_DA_CONTA),
    cupons_aprovados: contagem,
  }),
  cupons: z.object({
    itens: z.array(
      z.object({
        protocolo: z.string(),
        enviado_em: ts,
        status: z.enum(STATUS_DO_CUPOM),
        pontos: contagem,
        risco: z.int().min(0).max(100),
        sinais: z.array(z.enum(SINAIS)),
      }),
    ),
    proximo_cursor: z.string().nullable(),
  }),
  contas_ligadas: z.array(
    z.object({
      nome: z.string(),
      ligacao: z.enum(LIGACOES),
      situacao: z.enum(SITUACOES_DA_CONTA),
      cupons_aprovados: contagem,
    }),
  ),
})

/** M11: motivos ativos, na ordem. */
export const saidaMotivos = z.array(
  z.object({ id: z.int().positive(), texto: z.string(), permite_reenvio: z.boolean(), sinaliza_conta: z.boolean() }),
)

/**
 * Recusa única (10/11, pedido da Baly, decisão do responsável): o auditor só recusa, sem escolher motivo. Toda recusa do
 * painel usa este motivo, criado pela migração `recusa_unica` (sem reenvio e sem sinalizar a conta). O participante não
 * vê motivo no histórico; o aviso dele leva este texto. Os motivos antigos continuam no banco, fora do painel.
 */
export const TEXTO_DA_RECUSA = 'O cupom não foi aprovado na análise.'

/** O motivo da recusa única na lista do `motivos` (só se for o genérico de verdade: sem reenvio, sem sinalizar). */
export function motivoDaRecusa(motivos: readonly z.output<typeof saidaMotivos>[number][]) {
  return motivos.find((m) => m.texto === TEXTO_DA_RECUSA && !m.permite_reenvio && !m.sinaliza_conta) ?? null
}

/** M9 a M12. */
export const saidaDecisao = z.object({
  id: idDoCupom,
  status: z.enum(['aprovado', 'reprovado', 'em_analise']),
  pontos_creditados: contagem.optional(),
  permite_reenvio: z.boolean().optional(),
})

export type EntradaProximo = z.input<typeof entradaProximo>
export type EntradaAbrir = z.input<typeof entradaAbrir>
export type EntradaVer = z.input<typeof entradaVer>
export type EntradaFoto = z.input<typeof entradaFoto>
export type EntradaFicha = z.input<typeof entradaFicha>
export type EntradaDecidir = z.input<typeof entradaDecidir>
export type SaidaFila = z.output<typeof saidaFila>
export type SaidaReserva = z.output<typeof saidaReserva>
export type SaidaVer = z.output<typeof saidaVer>
export type SaidaFoto = z.output<typeof saidaFoto>
export type SaidaFicha = z.output<typeof saidaFicha>
export type SaidaMotivos = z.output<typeof saidaMotivos>
export type SaidaDecisao = z.output<typeof saidaDecisao>
export type EntradaDevolver = z.input<typeof entradaDevolver>
export type EntradaDevolverRecusado = z.input<typeof entradaDevolverRecusado>
export type SaidaDevolucao = z.output<typeof saidaDevolucao>
