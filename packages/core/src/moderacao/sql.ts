import { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import { LIGACOES, MOTIVOS_DA_DEVOLUCAO, MOTIVOS_INTERNOS, SITUACOES_DA_CONTA, STATUS_DO_CUPOM } from './esquemas.ts'

/**
 * As funções da migração `moderacao_v2` (frente B; S-06), todas `service_role`, com o ator e a sessão da
 * `SessaoVerificada` (D34): o `servico()` acrescenta `p_user_id` + `p_session_id` a cada chamada. **Ponto único de
 * ajuste** quando a B fechar os nomes e a forma das respostas: escrito contra a S-06 e o contrato, com dublês.
 */
export const FUNCOES_SQL_DA_MODERACAO = {
  fila: 'moderation_queue_stats',
  proximo: 'claim_next_receipt',
  abrir: 'claim_receipt',
  ver: 'receipt_for_review',
  /** P-171: o caminho para o servidor assinar, sem gravar a vista (migração `foto_vista_depois_da_url`). */
  foto: 'receipt_photo_path',
  /** P-171: grava a vista em `photo_views`, só depois da URL assinada. */
  fotoVista: 'receipt_photo_view',
  /** "leitura da ficha (nome: B)" na S-06: nome proposto aqui. */
  ficha: 'participant_sheet_for_review',
  motivos: 'rejection_reasons_staff',
  decidir: 'review_receipt',
  /**
   * S-24 (`planilha_de_participantes`): reprovar com o motivo interno. Confere o motivo e chama a `review_receipt` com o
   * motivo genérico, na mesma transação.
   */
  recusar: 'reject_receipt',
  liberar: 'release_receipt',
  /** S-14 (migração `devolver_para_correcao`): devolver o cupom reservado e, só a gestão, o já recusado. */
  devolver: 'return_receipt',
  devolverRecusado: 'return_rejected_receipt',
} as const

/** O auditor vai como `p_user_id` (CLAUDE.md, D34); trocar por `p_actor` é só aqui, se a B preferir. */
export const ATOR_DA_MODERACAO = 'p_user_id' as const

const tsDoBanco = z
  .string()
  .refine((valor) => paraTs(valor) !== null)
  .transform((valor) => paraTs(valor) ?? valor)

const inteiro = z.int().min(0)
const idDoBanco = z.int().positive()

// O que cada função devolve no sucesso. Campos a mais são ignorados: a saída do serviço é montada campo a campo.

export const respostaFila = z.object({
  total: inteiro,
  por_sinal: z.array(z.object({ sinal: z.string(), quantidade: inteiro })),
  mais_antigo_em: tsDoBanco.nullable(),
})

/** `claim_next_receipt` e `claim_receipt`. O protocolo é montado pelo serviço a partir do id. */
export const respostaReserva = z.object({ id: idDoBanco, reservado_ate: tsDoBanco })

export const respostaVer = z.object({
  id: idDoBanco,
  enviado_em: tsDoBanco,
  chave: z.string().regex(REGEX_CHAVE),
  reenvio_de: idDoBanco.nullable().optional(),
  participante: z.object({
    /** Só para o AAD da cifra do CPF (`profiles.cpf_enc:<id>`): nunca sai do serviço. */
    id: z.uuid(),
    nome: z.string().nullable(),
    cpf_enc: z.string().nullable(),
    uf: z.string().length(2).nullable().optional(),
    conta_dias: inteiro,
    email_confirmado_dias: inteiro.nullable().optional(),
    cupons_aprovados: inteiro,
  }),
  loja: z
    .object({ nome: z.string().nullable().optional(), cidade: z.string().nullable().optional() })
    .nullable()
    .optional(),
  risco: z.int().min(0).max(100),
  reservado_ate: tsDoBanco,
  itens: z.array(
    z.object({
      sku: z.string(),
      nome: z.string(),
      embalagem: z.string(),
      qtd: inteiro,
      pontos_unit: inteiro,
      pontos: inteiro,
      acima_limite: z.boolean().optional(),
    }),
  ),
  pontos_declarados: inteiro,
  teto: z.object({ de: inteiro, para: inteiro }).nullable().optional(),
  fotos: z.array(z.object({ foto_id: z.uuid(), ordem: inteiro })),
  sinais: z.array(
    z.object({
      codigo: z.string(),
      peso: z.number().optional(),
      params: z.record(z.string(), z.unknown()).nullable().optional(),
    }),
  ),
  pagina: z.object({ obrigatoria: z.boolean(), url: z.string().nullable().optional() }),
  /** S-14: opcional, para o cupom não cair entre a publicação e o `aplicar` da migração (lição do P-333). */
  correcao: z
    .object({
      motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
      devolvido_em: tsDoBanco,
      corrigido_em: tsDoBanco,
      pontos_antes: inteiro,
      foto_nova: z.boolean(),
      itens_antes: z.array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), qtd: inteiro })),
    })
    .nullable()
    .optional(),
})

/** O caminho volta **só ao serviço**, que assina a URL de 60 s; ele nunca sai daqui. */
export const respostaFoto = z.object({ bucket: z.string().optional(), path: z.string().max(200) })

/** `receipt_photo_view`: só `{ok: true}` (a recusa devolvida já virou falha no `chamar`). */
export const respostaFotoVista = z.object({ ok: z.literal(true) })

const situacao = z.enum(SITUACOES_DA_CONTA)

export const respostaFicha = z.object({
  participante: z.object({
    id: z.uuid(),
    nome: z.string().nullable(),
    cpf_enc: z.string().nullable(),
    // ficha_contato (10/11): opcionais, para a ficha não cair entre o deploy e o `aplicar` da migração.
    email: z.string().nullable().optional(),
    telefone_enc: z.string().nullable().optional(),
    conta_dias: inteiro,
    situacao,
    cupons_aprovados: inteiro,
  }),
  cupons: z.array(
    z.object({
      id: idDoBanco,
      enviado_em: tsDoBanco,
      status: z.enum(STATUS_DO_CUPOM),
      pontos: inteiro,
      risco: z.int().min(0).max(100),
      sinais: z.array(z.string()),
    }),
  ),
  proximo_antes_de: idDoBanco.nullable(),
  contas_ligadas: z.array(
    z.object({ nome: z.string().nullable(), ligacao: z.enum(LIGACOES), situacao, cupons_aprovados: inteiro }),
  ),
})

export const respostaMotivos = z.array(
  z.object({ id: idDoBanco, texto: z.string(), permite_reenvio: z.boolean(), sinaliza_conta: z.boolean() }),
)

/** `review_receipt`: o crédito é o do banco (`pontos_creditados`, ou `pontos` na forma antiga). */
export const respostaDecisao = z.object({
  id: idDoBanco,
  status: z.enum(['aprovado', 'reprovado']),
  pontos_creditados: inteiro.optional(),
  pontos: inteiro.optional(),
  permite_reenvio: z.boolean().optional(),
})

/** S-24: `reject_receipt`, a resposta da `review_receipt` com o motivo interno gravado. */
export const respostaRecusa = z.object({
  id: idDoBanco,
  status: z.literal('reprovado'),
  permite_reenvio: z.boolean().optional(),
  motivo_interno: z.enum(MOTIVOS_INTERNOS),
})

/** S-14: `return_receipt` e `return_rejected_receipt` (a recusa devolvida já virou falha no `chamar`). */
export const respostaDevolucao = z.object({ id: idDoBanco, status: z.literal('devolvido') })

/** `{uid}/{uuid}.jpg`, o mesmo do `cupom processar` (S-03). Outro formato: o serviço não assina. */
export const REGEX_CAMINHO_DA_FOTO =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/
