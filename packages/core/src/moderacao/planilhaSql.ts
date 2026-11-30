import { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import {
  DIRECOES_DA_CORRECAO,
  MOTIVOS_DA_DEVOLUCAO,
  MOTIVOS_INTERNOS,
  PAGINAS,
  PAPEIS_DA_EQUIPE,
  SITUACOES_DA_CONTA,
  STATUS_DO_CUPOM,
} from './esquemas.ts'

/**
 * As funções da migração `planilha_de_participantes` (frente B; S-24), todas `service_role`, com quem consulta como
 * `p_actor` e a sessão da `SessaoVerificada` (D34). Na `participant_for_staff`, `p_user_id` é a pessoa consultada (o
 * alvo), nunca quem consulta. O que cada uma devolve no sucesso; campos a mais são ignorados (a saída do serviço é
 * montada campo a campo).
 */
export const FUNCOES_SQL_DA_PLANILHA = {
  listar: 'participants_list',
  ver: 'participant_for_staff',
  cupom: 'receipt_for_staff',
  /** Como o P-171 da moderação: o caminho para o servidor assinar, sem gravar a vista. */
  foto: 'receipt_photo_path_for_staff',
  /** A vista em `photo_views`, só depois da URL assinada (vale para a reavaliação: a foto vista em 30 min). */
  fotoVista: 'receipt_photo_view_for_staff',
  reavaliar: 'reapprove_receipt',
  /** S-26 (migração `corrigir_cupom_aprovado`): a correção dos pontos do cupom aprovado, só da gestão. */
  corrigir: 'correct_approved_receipt',
  /** S-27 (migração `busca_celular_sem_teto`): a busca pelo hash do celular (auditada no banco, sem o número). */
  porCelular: 'participants_by_phone',
  /** S-27: a preparação dos já cadastrados, só da gestão: os pendentes (a cifra só para o serviço) e o preenchimento. */
  celularesPendentes: 'phone_hash_pending',
  preencherCelulares: 'phone_hash_fill',
} as const

export const ATOR_DA_PLANILHA = 'p_actor' as const

/** `timestamptz` do jsonb → ISO 8601 em UTC. */
const tsDoBanco = z
  .string()
  .refine((valor) => paraTs(valor) !== null)
  .transform((valor) => paraTs(valor) ?? valor)

/** O mesmo instante, cru (com os microssegundos), para o cursor: arredondar pularia cupom no "Carregar mais". */
export const tsCruDoBanco = z
  .string()
  .max(40)
  .refine((valor) => paraTs(valor) !== null)

const inteiro = z.int().min(0)
const idDoBanco = z.int().positive()
const situacao = z.enum(SITUACOES_DA_CONTA)
const motivoInterno = z.object({ codigo: z.enum(MOTIVOS_INTERNOS) }).nullable()
const pessoaDaEquipe = z.object({ nome: z.string().nullable(), papel: z.enum(PAPEIS_DA_EQUIPE) }).nullable()

/** Uma pessoa da planilha: o `cpf_enc` (e o id, que é o AAD da cifra) só para o serviço mascarar e descartar. */
const pessoa = z.object({
  id: z.uuid(),
  nome: z.string().nullable(),
  cpf_enc: z.string().nullable(),
  uf: z.string().length(2).nullable(),
  situacao,
  cadastro_em: tsDoBanco,
  cupons: inteiro,
})

export const respostaListar = z.object({
  itens: z.array(pessoa),
  /** A chave do nome e o id da última linha, quando há mais gente. Carrega o nome: o serviço o embala no cursor. */
  proximo: z.object({ chave: z.string().max(400), id: z.uuid() }).nullable(),
})

export const respostaPessoa = z.object({
  participante: pessoa,
  cupons: z.array(
    z.object({
      id: idDoBanco,
      status: z.enum(STATUS_DO_CUPOM),
      enviado_em: tsDoBanco,
      decidido_em: tsDoBanco.nullable(),
      pontos_declarados: inteiro,
      pontos_aprovados: inteiro.nullable(),
      motivo_interno: motivoInterno,
      reavaliado: z.boolean(),
    }),
  ),
  proximo: z.object({ em: tsCruDoBanco, id: idDoBanco }).nullable(),
})

/** Valores simples do histórico (as chaves de `audit_chaves`); listas e objetos o serviço descarta. */
const dadoDoHistorico = z.unknown()

export const respostaCupomDaEquipe = z.object({
  id: idDoBanco,
  status: z.enum(STATUS_DO_CUPOM),
  enviado_em: tsDoBanco,
  chave: z.string().regex(REGEX_CHAVE),
  reenvio_de: idDoBanco.nullable(),
  reenviado_como: idDoBanco.nullable(),
  participante: z.object({
    /** Só para o AAD da cifra do CPF e para o link da pessoa na planilha. */
    id: z.uuid(),
    nome: z.string().nullable(),
    cpf_enc: z.string().nullable(),
    uf: z.string().length(2).nullable(),
    situacao,
    conta_dias: inteiro,
    email_confirmado_dias: inteiro.nullable(),
    cupons_aprovados: inteiro,
    anonimizado: z.boolean(),
  }),
  loja: z.object({ nome: z.string().nullable().optional(), cidade: z.string().nullable().optional() }).nullable(),
  risco: z.int().min(0).max(100),
  sinais: z
    .array(
      z.object({
        codigo: z.string(),
        peso: z.number().optional(),
        params: z.record(z.string(), z.unknown()).nullable().optional(),
      }),
    )
    .nullable(),
  pontos_declarados: inteiro,
  pontos_aprovados: inteiro.nullable(),
  pontos_creditados: inteiro.nullable(),
  corrigido: z.boolean(),
  itens: z.array(
    z.object({
      sku: z.string(),
      nome: z.string(),
      embalagem: z.string(),
      qtd: inteiro,
      qtd_aprovada: inteiro.nullable(),
      pontos_unit: inteiro,
      pontos: inteiro,
      acima_limite: z.boolean(),
    }),
  ),
  teto: z.object({ de: inteiro, para: inteiro }).nullable(),
  fotos: z.array(z.object({ foto_id: z.uuid(), ordem: inteiro })),
  pagina: z.object({
    obrigatoria: z.boolean(),
    url: z.string().nullable().optional(),
    resultado: z.enum(PAGINAS).nullable(),
    /** A reavaliação só aprova com o "confere" (obrigatória, ou "diverge" registrado na recusa): regra do banco. */
    exigida_na_reavaliacao: z.boolean(),
  }),
  reservado_ate: tsDoBanco.nullable(),
  correcao: z
    .object({
      motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
      devolvido_em: tsDoBanco,
      corrigido_em: tsDoBanco,
      pontos_antes: inteiro,
      foto_nova: z.boolean(),
      itens_antes: z.array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), qtd: inteiro })),
    })
    .nullable(),
  devolucao: z
    .object({
      motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
      texto: z.string(),
      status_anterior: z.enum(['em_analise', 'reprovado']),
      por: pessoaDaEquipe,
      devolvido_em: tsDoBanco,
      corrigido_em: tsDoBanco.nullable(),
      justificativa: z.string().nullable(),
    })
    .nullable(),
  decidido_por: pessoaDaEquipe,
  decidido_em: tsDoBanco.nullable(),
  motivo_recusa: z.string().nullable(),
  motivo_interno: motivoInterno,
  reavaliacao: z
    .object({
      decisao: z.enum(['aprovar', 'corrigir']),
      justificativa: z.string(),
      por: pessoaDaEquipe,
      em: tsDoBanco,
      recusado_por: pessoaDaEquipe,
      recusado_em: tsDoBanco,
      motivo_interno_antes: motivoInterno,
    })
    .nullable(),
  historico: z.array(
    z.object({
      em: tsDoBanco,
      acao: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/),
      autor: z.union([z.literal('participante'), z.literal('sistema'), pessoaDaEquipe.unwrap()]),
      dados: z.record(z.string(), dadoDoHistorico),
    }),
  ),
  /**
   * O que a tela oferece, com as condições das funções que executam (`reapprove_receipt` e `return_rejected_receipt`):
   * o banco calcula; o papel de gestão a tela confere pelo `admin eu`.
   */
  pode_reavaliar: z.boolean(),
  pode_devolver: z.boolean(),
  /**
   * S-26: a correção pela gestão e o quadro "Corrigir pontos". Opcionais: antes do `aplicar` da migração o banco não
   * os devolve (o site sobe antes, e o cupom abre sem o quadro).
   */
  correcao_gestao: z
    .object({
      direcao: z.enum(DIRECOES_DA_CORRECAO),
      pontos_antes: inteiro,
      pontos_depois: inteiro,
      creditados_antes: inteiro,
      creditados_depois: inteiro,
      lancamento: z.int(),
      brindes_concedidos: inteiro,
      brindes_cancelados: inteiro,
      brindes_mantidos: inteiro,
      itens: z.array(
        z.object({
          sku: z.string(),
          nome: z.string(),
          embalagem: z.string(),
          qtd: inteiro,
          pontos_unit: inteiro,
          pontos: inteiro,
        }),
      ),
      justificativa: z.string(),
      por: pessoaDaEquipe,
      em: tsDoBanco,
    })
    .nullable()
    .optional(),
  pode_corrigir: z.boolean().optional(),
  /**
   * S-26: o que a tela da gestão usa para montar a correção (os produtos que entram, com os pontos deles neste cupom) e
   * avisar o que ela faz com o saldo e os brindes. Só para a gestão e só no aprovado ainda não corrigido.
   */
  correcao_previa: z
    .object({
      produtos: z
        .array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), pontos: inteiro }))
        .max(500),
      acumulado: inteiro,
      creditados: inteiro,
      teto: inteiro,
      teto_cupom: inteiro.nullable(),
      brindes: z.array(z.object({ nome: z.string(), faixa_pontos: inteiro, status: z.string() })),
    })
    .nullable()
    .optional(),
})

/** S-26: o resultado da correção (`correct_approved_receipt`); o conflito de interesse volta como recusa devolvida. */
export const respostaCorrecaoDePontos = z.object({
  id: idDoBanco,
  status: z.enum(['aprovado', 'estornado']),
  direcao: z.enum(DIRECOES_DA_CORRECAO),
  pontos_antes: inteiro,
  pontos_depois: inteiro,
  lancamento: z.int(),
  brindes_concedidos: inteiro,
  brindes_cancelados: inteiro,
  brindes_mantidos: inteiro,
})

/** O caminho volta **só ao serviço**, que assina a URL de 60 s; ele nunca sai daqui. */
export const respostaFotoDaEquipe = z.object({ bucket: z.string().optional(), path: z.string().max(200) })
export const respostaFotoVistaDaEquipe = z.object({ ok: z.literal(true) })

export const respostaReavaliacao = z.object({
  id: idDoBanco,
  status: z.literal('aprovado'),
  pontos_aprovados: inteiro,
  pontos_creditados: inteiro,
  brindes_concedidos: inteiro,
  corrigido: z.boolean(),
})

/** S-27: os perfis com celular e sem hash (o id e a cifra, só para o serviço decifrar) e quantos faltam ao todo. */
export const respostaCelularesPendentes = z.object({
  itens: z.array(z.object({ id: z.uuid(), telefone_enc: z.string().max(512) })).max(500),
  // (com `p_limite` 0, a lista vem vazia: só a contagem)
  faltam: inteiro,
})

export const respostaCelularesPreenchidos = z.object({ gravados: inteiro })
