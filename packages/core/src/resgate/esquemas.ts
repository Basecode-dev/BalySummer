import { z } from 'zod'
import { ehLinkDeRastreio } from '../nucleo/link.ts'
import { esquemaCursor } from '../conta/avisos.ts'
import { UFS } from '../endereco/esquemas.ts'

/**
 * Esquemas do resgate, da logística, do estoque, do catálogo da equipe e dos prêmios (S-07; CONTRATO-TELAS P4, L1 a
 * L5, T1, T2, G1 a G8 e U4). Puros: a tela importa os mesmos para pré-validar. Do cliente nunca vêm `user_id`, custo
 * em pontos, saldo, status, estoque, cifra ou hash do endereço, forma de entrega nem horários.
 */

/** As 27 UFs vêm do endereço (frente U, `@baly/core/endereco/esquemas`): uma lista só para o CEP e o resgate (P-092). */
export { UFS }

/**
 * Regulamento vs3 (S-12, 17/11): o brinde da faixa é concedido automaticamente. Com endereço e celular no perfil, nasce
 * `solicitado` (em conferência, com o prazo de 30 dias); sem um deles, nasce `disponivel`, que agora quer dizer
 * "aguardando endereço e celular" (mesmo nome, para não mexer nos leitores), e é liberado sozinho quando o perfil fica
 * completo. `nao_entregue` (regulamento 9.11): encerrado depois de 3 tentativas de entrega, sem reenvio (terminal).
 * `aguardando_endereco` é legado (S-09): o banco não o grava mais; fica no tipo até as telas deixarem de citá-lo.
 */
export const STATUS_DO_RESGATE = [
  'disponivel',
  'aguardando_endereco',
  'solicitado',
  'aprovado',
  'separado',
  'enviado',
  'entregue',
  'nao_entregue',
  'cancelado',
] as const
export type StatusDoResgate = (typeof STATUS_DO_RESGATE)[number]

/**
 * O que a logística filtra (L1). auditoria_resgates (10/11): `solicitado` (em conferência) é do auditor; a logística
 * começa no `aprovado`. S-12: `nao_entregue` (3 tentativas de entrega, regulamento 9.11) também é dela.
 */
export const STATUS_DA_LOGISTICA = ['aprovado', 'separado', 'enviado', 'entregue', 'nao_entregue', 'cancelado'] as const
export type StatusDaLogistica = (typeof STATUS_DA_LOGISTICA)[number]

/** Motivos do ajuste de estoque (G8): lista fechada, nada de texto livre na auditoria. */
export const MOTIVOS_DO_AJUSTE = ['avaria', 'contagem', 'devolucao_fornecedor', 'correcao'] as const

/** Teto de uma reposição (parâmetro `reposicao_max` da migração; o banco confere de novo). */
export const REPOSICAO_MAXIMA = 10_000

const ts = z.string()
const id = z.int().positive()
const INCOMPLETO = { error: 'endereco_incompleto' } as const

/** Texto do endereço: espaços nas pontas e repetidos saem; sem caractere de controle. */
function textoDoEndereco(minimo: number, maximo: number) {
  return z
    .string(INCOMPLETO)
    .transform((texto) => texto.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(minimo, INCOMPLETO)
        .max(maximo, INCOMPLETO)
        .refine((texto) => !/\p{Cc}/u.test(texto), INCOMPLETO),
    )
}

/** P4: endereço em claro (o servidor cifra). CEP com ou sem hífen; número com letras ou "S/N". */
export const esquemaEndereco = z.strictObject(
  {
    cep: z
      .string(INCOMPLETO)
      .transform((cep) => cep.replace(/[\s.-]/g, ''))
      .pipe(z.string().regex(/^\d{8}$/, INCOMPLETO)),
    logradouro: textoDoEndereco(3, 120),
    numero: z
      .string(INCOMPLETO)
      .transform((numero) => numero.trim().toUpperCase())
      .pipe(z.string().regex(/^(?:[0-9A-Z/ -]{1,10}|S\/N)$/, INCOMPLETO))
      .refine((numero) => /[0-9A-Z]/.test(numero), INCOMPLETO),
    complemento: textoDoEndereco(0, 60).optional(),
    bairro: textoDoEndereco(2, 80),
    cidade: textoDoEndereco(2, 80),
    uf: z.enum(UFS, INCOMPLETO),
    /** Ponto de referência (10/11, pedido da logística): opcional, como o complemento; vai dentro da cifra. */
    referencia: textoDoEndereco(0, 80).optional(),
  },
  INCOMPLETO,
)
export type Endereco = z.output<typeof esquemaEndereco>

const esquemaLimite = z.int().min(1).max(200)

// ── Resgate do participante (P4, desligado na S-09) e endereço de entrega no perfil ─────────────────────────────

/** P4 desligado (S-09): o serviço só responde `resgate_desativado`; o prêmio fica para o registro. */
export const entradaPedirResgate = z.strictObject({ premio_id: id })

/** `conta endereco definir` (S-09; Turnstile `endereco`, separado pelo pipeline). A senha é conferida pelo Auth. */
export const entradaDefinirEndereco = z.strictObject({
  endereco: esquemaEndereco,
  senha: z.string().min(1).max(72),
})

export const saidaDefinirEndereco = z.object({
  /** Mascarado: sem o número completo, o CEP completo nem o complemento. */
  resumo: z.string(),
  atualizado_em: ts,
  /**
   * S-12 (regulamento vs3): brindes que esperavam endereço e celular (`disponivel`) e foram liberados para a entrega
   * agora (`solicitado`, prazo de 30 dias a partir daqui), porque o perfil ficou completo.
   */
  brindes_liberados: z.int().min(0),
  /** S-11: brindes já confirmados e ainda em conferência (`solicitado`, entrega em casa) que receberam o endereço novo. */
  brindes_atualizados: z.int().min(0),
  /**
   * S-11: brindes já com a logística (`aprovado`, `separado`, `enviado`): seguem com o endereço que já estava no
   * pedido; a tela diz quantos e orienta falar com o atendimento.
   */
  brindes_com_a_logistica: z.int().min(0),
})
export type SaidaDefinirEndereco = z.output<typeof saidaDefinirEndereco>

/** `conta endereco` (ler): `resumo` mascarado; nulo sem endereço cadastrado. */
export const saidaEnderecoDoPerfil = z.object({
  cadastrado: z.boolean(),
  resumo: z.string().nullable(),
  atualizado_em: ts.nullable(),
})
export type SaidaEnderecoDoPerfil = z.output<typeof saidaEnderecoDoPerfil>

// ── Logística (L1 a L5) e sinalização (U4) ──────────────────────────────────────────────────────────────────────

export const esquemaProtocoloResgate = z.string().regex(/^BALY-2026-\d{6,12}$/)

export const ORIGENS_DO_RESGATE = ['faixa', 'pedido'] as const

export const entradaLogisticaListar = z.strictObject({
  status: z.enum(STATUS_DA_LOGISTICA).optional(),
  protocolo: esquemaProtocoloResgate.optional(),
  cursor: esquemaCursor.optional(),
  limite: esquemaLimite.optional(),
})

export const saidaLogisticaListar = z.object({
  itens: z.array(
    z.object({
      id,
      protocolo: z.string(),
      /** Nome abreviado ("Juliana P."): o completo só no `logistica ver`. */
      participante: z.string(),
      premio: z.object({ modelo: z.string() }),
      em: ts,
      status: z.enum(STATUS_DO_RESGATE),
      rastreio: z.string().nullable(),
      /** S-09: `faixa` (brinde automático) ou `pedido` (resgate antigo). */
      origem: z.enum(ORIGENS_DO_RESGATE),
      /** S-09: postagem até esta data (regulamento 9.2); nulo no resgate antigo. */
      prazo_postagem_ate: ts.nullable(),
      /** Prazo vencido em estado que depende da logística (solicitado, aprovado ou separado). */
      atrasado: z.boolean(),
      /**
       * resgate_celular (10/11): de onde contam os 30 dias (a barra do prazo). S-12: a liberação para a entrega (o perfil
       * com endereço e celular), não mais uma confirmação do participante.
       */
      confirmado_em: ts.nullable(),
      /** Brindes da mesma pessoa que ainda dependem da logística (este incluído): juntar num envio só. */
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})
export type SaidaLogisticaListar = z.output<typeof saidaLogisticaListar>

export const entradaLogisticaVer = z.strictObject({
  id,
  cursor: esquemaCursor.optional(),
  limite: esquemaLimite.optional(),
})

const enderecoDecifrado = z.object({
  cep: z.string(),
  logradouro: z.string(),
  numero: z.string(),
  complemento: z.string().nullable(),
  bairro: z.string(),
  cidade: z.string(),
  uf: z.string(),
  referencia: z.string().nullable(),
})

export const saidaLogisticaVer = z.object({
  id,
  protocolo: z.string(),
  status: z.enum(STATUS_DO_RESGATE),
  pontos: z.int(),
  premio: z.object({ nome: z.string(), modelo: z.string() }),
  /** **L**: nome completo, só para a logística. */
  destinatario: z.string(),
  /** **L** (P-393, 04/12): o CPF inteiro, `000.000.000-00`, para a NF-e do envio; oculto se a cifra não abre. */
  cpf: z.string(),
  /** **L**: decifrado só aqui; nulo se a cifra não abre (resgate antigo) ou o brinde ainda espera o endereço. */
  endereco: enderecoDecifrado.nullable(),
  /** Quantas outras contas já pediram resgate para o mesmo endereço (CEP, número e complemento). */
  enderecos_outras_contas: z.int().min(0),
  /** **L** (resgate_celular, 10/11): completo, `(11) 98765-4321`; nulo se não houver ou a cifra não abrir. */
  celular: z.string().nullable(),
  confirmado_em: ts.nullable(),
  /** Os outros brindes da mesma pessoa ainda na logística, pelo prazo: para juntar num envio só. */
  outros_brindes: z.array(
    z.object({
      id,
      protocolo: z.string(),
      modelo: z.string(),
      status: z.enum(STATUS_DO_RESGATE),
      prazo_postagem_ate: ts.nullable(),
    }),
  ),
  eventos: z.array(z.object({ status: z.enum(STATUS_DO_RESGATE), em: ts, por: z.string().nullable() })),
  rastreio: z.string().nullable(),
  /** S-16: o link da página de rastreio (nulo antes do envio ou nos enviados antes da rastreio_link). */
  rastreio_url: z.string().nullable(),
  origem: z.enum(ORIGENS_DO_RESGATE),
  prazo_postagem_ate: ts.nullable(),
  atrasado: z.boolean(),
  /** S-13: a faixa usa o estoque por modelo (os ioiôs): a separação pede o modelo. */
  por_modelo: z.boolean(),
  /** S-13: o modelo escolhido na separação (nulo antes dela, ou na faixa comum). */
  modelo_escolhido: z.object({ id, nome: z.string() }).nullable(),
  /** S-13: antes da separação de um ioiô, os modelos com unidade em estoque (a tela oferece só estes). */
  modelos_disponiveis: z.array(z.object({ id, nome: z.string(), disponivel: z.int() })),
  cupons_aprovados: z.object({
    itens: z.array(
      z.object({
        protocolo: z.string(),
        emissao: z.string(),
        loja: z.object({ cnpj: z.string(), nome: z.string().nullable(), uf: z.string() }),
        pontos: z.int(),
        aprovado_em: ts.nullable(),
      }),
    ),
    proximo_cursor: z.string().nullable(),
  }),
})
export type SaidaLogisticaVer = z.output<typeof saidaLogisticaVer>

export const entradaId = z.strictObject({ id })

export const saidaConferir = z.object({ id, status: z.literal('aprovado') })

const codigoDeRastreio = z
  .string({ error: 'rastreio_obrigatorio' })
  .trim()
  .min(3, { error: 'rastreio_obrigatorio' })
  .max(60, { error: 'rastreio_obrigatorio' })
  .refine((rastreio) => !/\p{Cc}/u.test(rastreio), { error: 'rastreio_obrigatorio' })

/**
 * S-16: o link da página de rastreio (qualquer transportadora), só `https://` e no formato que o banco confere
 * (`nucleo/link.ts`). O banco exige o link ao marcar como enviado; aqui, o formato.
 */
const linkDeRastreio = z
  .string({ error: 'link_de_rastreio_obrigatorio' })
  .trim()
  .min(1, { error: 'link_de_rastreio_obrigatorio' })
  .refine((link) => ehLinkDeRastreio(link), { error: 'link_de_rastreio_invalido' })

export const entradaAvancar = z.strictObject({
  id,
  rastreio: codigoDeRastreio.optional(),
  /** S-16: com o código, o link da página de rastreio (obrigatório no banco para enviar à casa do participante). */
  rastreio_url: linkDeRastreio.optional(),
  /** S-13: na separação de um ioiô, o modelo escolhido (o banco confere se está ativo e tem saldo). */
  modelo_id: id.optional(),
})

export const saidaAvancar = z.object({
  id,
  status: z.enum(['separado', 'enviado', 'entregue']),
  rastreio: z.string().nullable(),
  /** S-16: o link de rastreio gravado (nulo antes do envio). */
  rastreio_url: z.string().nullable(),
  /** S-13: o modelo gravado na separação de um ioiô; nulo nos outros avanços. */
  modelo: z.object({ id, nome: z.string() }).nullable(),
})

/** S-16: corrigir o código e o link do brinde enviado (os dois obrigatórios); o participante é avisado de novo. */
export const entradaCorrigirRastreio = z.strictObject({ id, rastreio: codigoDeRastreio, rastreio_url: linkDeRastreio })
export const saidaCorrigirRastreio = z.object({
  id,
  protocolo: z.string(),
  rastreio: z.string(),
  rastreio_url: z.string(),
  /** Falso quando o código e o link eram os mesmos: nada mudou e ninguém foi avisado de novo. */
  alterado: z.boolean(),
})
export type SaidaCorrigirRastreio = z.output<typeof saidaCorrigirRastreio>

/**
 * S-12, desfechos do brinde enviado (só logística): `logistica.naoEntregue` encerra depois das 3 tentativas de entrega,
 * sem reenvio (regulamento 9.11; sino e e-mail ao participante, só com o protocolo); `logistica.reenviar` devolve o
 * extraviado ou avariado para a separação, sem rastreio, para ser enviado de novo (9.9). Entrada só com o `id`.
 */
export const saidaNaoEntregue = z.object({ id, protocolo: z.string(), status: z.literal('nao_entregue') })
export type SaidaNaoEntregue = z.output<typeof saidaNaoEntregue>

export const saidaReenviar = z.object({ id, protocolo: z.string(), status: z.literal('separado') })
export type SaidaReenviar = z.output<typeof saidaReenviar>

/** Texto livre da equipe (cancelamento, sinalização): 10 a 200 caracteres, conferidos também no banco. */
export const esquemaMotivo = z
  .string({ error: 'motivo_obrigatorio' })
  .trim()
  .min(10, { error: 'motivo_obrigatorio' })
  .max(200, { error: 'motivo_obrigatorio' })
  .refine((motivo) => !/\p{Cc}/u.test(motivo), { error: 'motivo_obrigatorio' })

export const entradaCancelar = z.strictObject({ id, motivo: esquemaMotivo })

export const saidaCancelar = z.object({ id, status: z.literal('cancelado'), pontos_devolvidos: z.int() })

// ── Conferência dos pedidos pelo auditor (auditoria_resgates, 10/11) ─────────────────────────────────────────────

/** A situação da conta do participante (`profiles.status`). */
export const SITUACOES_DO_PERFIL = ['ativo', 'sinalizado', 'bloqueado'] as const

export const entradaConferenciaListar = z.strictObject({
  cursor: esquemaCursor.optional(),
  limite: esquemaLimite.optional(),
})

const brindeDaPessoa = z.object({
  id,
  protocolo: z.string(),
  modelo: z.string(),
  status: z.enum(STATUS_DO_RESGATE),
  prazo_postagem_ate: ts.nullable(),
})

export const saidaConferenciaListar = z.object({
  itens: z.array(
    z.object({
      id,
      protocolo: z.string(),
      /** Nome abreviado ("Juliana P."): o completo só no `conferencia ver`. */
      participante: z.string(),
      situacao: z.enum(SITUACOES_DO_PERFIL),
      premio: z.object({ nome: z.string(), modelo: z.string() }),
      /** A faixa (pontos) do brinde. */
      pontos: z.int(),
      confirmado_em: ts.nullable(),
      prazo_postagem_ate: ts.nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})
export type SaidaConferenciaListar = z.output<typeof saidaConferenciaListar>

export const saidaConferenciaVer = z.object({
  id,
  protocolo: z.string(),
  status: z.enum(STATUS_DO_RESGATE),
  pontos: z.int(),
  premio: z.object({ nome: z.string(), modelo: z.string() }),
  confirmado_em: ts.nullable(),
  prazo_postagem_ate: ts.nullable(),
  atrasado: z.boolean(),
  participante: z.object({
    /** Completo, para conferir a entrega (como a logística). */
    nome: z.string(),
    /** Mascarado. */
    cpf: z.string(),
    email: z.string().nullable(),
    /** Completo, `(11) 98765-4321`; nulo se não houver ou a cifra não abrir. */
    celular: z.string().nullable(),
    situacao: z.enum(SITUACOES_DO_PERFIL),
    conta_dias: z.int().min(0),
    /** Pontos acumulados (até o teto por CPF). */
    acumulado: z.int().min(0),
    cupons_aprovados: z.int().min(0),
  }),
  endereco: enderecoDecifrado.nullable(),
  /**
   * S-11: quando o titular trocou o endereço ou o celular depois da confirmação (a última vez); nulo se não trocou. A
   * tela mostra como sinal, e a confirmação exige ter aberto o pedido depois da troca.
   */
  dados_atualizados_em: ts.nullable(),
  enderecos_outras_contas: z.int().min(0),
  outros_brindes: z.array(brindeDaPessoa),
})
export type SaidaConferenciaVer = z.output<typeof saidaConferenciaVer>

/** Devolver: o texto para o participante corrigir (10 a 400 caracteres; vai só para ele). */
const textoDaDevolucao = z
  .string({ error: 'motivo_obrigatorio' })
  .transform((texto) => texto.replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(10, { error: 'motivo_obrigatorio' })
      .max(400, { error: 'motivo_obrigatorio' })
      .refine((texto) => !/\p{Cc}/u.test(texto), { error: 'motivo_obrigatorio' }),
  )
export const entradaDevolver = z.strictObject({ id, texto: textoDaDevolucao })
export const saidaDevolver = z.object({ id, status: z.literal('disponivel') })

// ── S-21 (P-346, 26/11): a conferência por pessoa ─────────────────────────────────────────────────────────────────

/** A fila com uma linha por pessoa: os brindes dela em conferência. */
export const saidaConferenciaPessoas = z.object({
  itens: z.array(
    z.object({
      /** O brinde mais antigo da pessoa em conferência: o link para o grupo. */
      id,
      /** Nome abreviado ("Juliana P."): o completo só no `conferencia ver-pessoa`. */
      participante: z.string(),
      situacao: z.enum(SITUACOES_DO_PERFIL),
      brindes: z
        .array(
          z.object({
            id,
            protocolo: z.string(),
            pontos: z.int(),
            premio: z.object({ nome: z.string(), modelo: z.string() }),
          }),
        )
        .min(1),
      /** A liberação mais antiga e o prazo que vence primeiro. */
      confirmado_em: ts.nullable(),
      prazo_postagem_ate: ts.nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})
export type SaidaConferenciaPessoas = z.output<typeof saidaConferenciaPessoas>

/** Um brinde do grupo (em conferência, no mesmo endereço). */
const brindeDoGrupo = z.object({
  id,
  protocolo: z.string(),
  status: z.enum(STATUS_DO_RESGATE),
  pontos: z.int(),
  premio: z.object({ nome: z.string(), modelo: z.string() }),
  confirmado_em: ts.nullable(),
  prazo_postagem_ate: ts.nullable(),
  atrasado: z.boolean(),
  /** S-11: a última troca do endereço ou do celular pelo titular depois da liberação deste brinde. */
  dados_atualizados_em: ts.nullable(),
})

export const saidaConferenciaVerPessoa = z.object({
  /** O brinde aberto. */
  id,
  participante: saidaConferenciaVer.shape.participante,
  endereco: enderecoDecifrado.nullable(),
  enderecos_outras_contas: z.int().min(0),
  brindes: z.array(brindeDoGrupo).min(1),
  outros_brindes: z.array(brindeDaPessoa),
})
export type SaidaConferenciaVerPessoa = z.output<typeof saidaConferenciaVerPessoa>

/** De 1 a 20 pedidos, sem repetição (o banco confere o dono, a situação, a entrega e o endereço). */
const idsDoGrupo = z
  .array(id)
  .min(1)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length)

export const entradaGrupo = z.strictObject({ ids: idsDoGrupo })
export const saidaConferirGrupo = z.object({ ids: z.array(id).min(1), status: z.literal('aprovado') })
export const entradaDevolverGrupo = z.strictObject({ ids: idsDoGrupo, texto: textoDaDevolucao })
export const saidaDevolverGrupo = z.object({ ids: z.array(id).min(1), status: z.literal('disponivel') })

/** U4: protocolo de um cupom (`C-123`) ou de um resgate (`BALY-2026-000123`) do participante. */
export const entradaSinalizar = z.strictObject({
  protocolo: z.union([z.string().regex(/^C-\d{1,12}$/), esquemaProtocoloResgate]),
  motivo: esquemaMotivo,
})

/** Conta bloqueada continua bloqueada (a sinalização é idempotente e não rebaixa o bloqueio). */
export const saidaSinalizar = z.object({ situacao: z.enum(['sinalizado', 'bloqueado']), novo: z.boolean() })

// ── Estoque (T1, T2, G8) ────────────────────────────────────────────────────────────────────────────────────────

const ESTADOS_DO_ESTOQUE = ['disponivel', 'ultimas_unidades', 'esgotado'] as const

export const saidaEstoqueListar = z.array(
  z.object({
    premio_id: id,
    nome: z.string(),
    modelo: z.string(),
    faixa_pontos: z.int(),
    /** brindes_especificacao: o que vem no brinde (texto simples) e a URL pública da foto, montada pelo servidor. */
    descricao: z.string().nullable(),
    imagem_url: z.string().nullable(),
    estoque_total: z.int(),
    reservado: z.int(),
    entregue: z.int(),
    disponivel: z.int(),
    pct_restante: z.number(),
    estado: z.enum(ESTADOS_DO_ESTOQUE),
    ativo: z.boolean(),
    valor_mercado: z.number().nullable(),
    teve_resgate: z.boolean(),
    /** S-13: faixa com estoque por modelo (os ioiôs): os números próprios não valem; o estoque é o dos modelos. */
    por_modelo: z.boolean(),
    /**
     * S-28: o nome do item que a faixa tem em estoque ("Minicooler" na faixa "1 FD Baly + Cooler"); nulo = o nome sai
     * do da faixa (`nomePelaRegra`).
     */
    nome_no_estoque: z.string().nullable(),
  }),
)
export type SaidaEstoqueListar = z.output<typeof saidaEstoqueListar>

/**
 * S-28: o ritmo das concessões (`stock_pace`): as não canceladas de cada faixa nos últimos `dias` (14), a partir de
 * `desde`; só as faixas com pelo menos uma.
 */
export const saidaRitmo = z.object({
  dias: z.int().positive(),
  desde: z.string(),
  faixas: z.array(z.object({ premio_id: id, concedidos: z.int().positive() })),
})
export type SaidaRitmo = z.output<typeof saidaRitmo>

/**
 * P-130: chave de idempotência das ações da equipe que somam ou criam (repor, criar prêmio). A tela gera ao abrir a
 * folha e repete no "tentar de novo"; sem ela, o serviço gera uma (pedido novo a cada chamada).
 */
const idem = z.uuid().optional()

export const entradaRepor = z.strictObject({
  premio_id: id,
  quantidade: z
    .int({ error: 'quantidade_invalida' })
    .min(1, { error: 'quantidade_invalida' })
    .max(REPOSICAO_MAXIMA, { error: 'quantidade_invalida' }),
  idem,
})

export const entradaAjustar = z.strictObject({
  premio_id: id,
  estoque_total: z
    .int({ error: 'quantidade_invalida' })
    .min(0, { error: 'quantidade_invalida' })
    .max(1_000_000, { error: 'quantidade_invalida' }),
  motivo: z.enum(MOTIVOS_DO_AJUSTE).optional(),
})

export const saidaEstoque = z.object({
  estoque_total: z.int(),
  disponivel: z.int(),
  estado: z.enum(ESTADOS_DO_ESTOQUE),
})

/** T2: `repetido` = o mesmo `idem` já tinha reposto (o banco devolve o resultado da primeira vez, sem somar de novo). */
export const saidaReposicao = saidaEstoque.extend({ repetido: z.boolean() })

// ── Estoque por modelo de ioiô (S-13) ───────────────────────────────────────────────────────────────────────────

/** Os modelos (total recebido, separado e em mãos), o estoque comum e as faixas que usam os modelos. */
export const saidaModelos = z.object({
  modelos: z.array(
    z.object({
      id,
      nome: z.string(),
      estoque_total: z.int(),
      /** Unidades atribuídas a pedidos não cancelados: separados, enviados, entregues e não entregues. */
      separado: z.int(),
      /** Em mãos, sem dono: o que a logística pode separar. */
      disponivel: z.int(),
      ativo: z.boolean(),
    }),
  ),
  /** Estoque comum: em mãos − pendentes (ioiôs concedidos que ainda esperam a separação) = restante. */
  estoque: z.object({
    total: z.int(),
    separado: z.int(),
    em_maos: z.int(),
    pendentes: z.int(),
    restante: z.int(),
  }),
  faixas: z.array(z.object({ premio_id: id, nome: z.string(), faixa_pontos: z.int(), ativo: z.boolean() })),
})
export type SaidaModelos = z.output<typeof saidaModelos>

export const entradaCriarModelo = z.strictObject({
  nome: z
    .string({ error: 'nome_do_modelo_invalido' })
    .transform((nome) => nome.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(2, { error: 'nome_do_modelo_invalido' })
        .max(60, { error: 'nome_do_modelo_invalido' })
        .refine((nome) => !/[\p{Cc}<>]/u.test(nome), { error: 'nome_do_modelo_invalido' }),
    ),
})
export const saidaModeloCriado = z.object({ id, nome: z.string() })
export const saidaModeloRemovido = z.object({ id, removido: z.enum(['apagado', 'desativado']) })

export const entradaReporModelo = z.strictObject({
  modelo_id: id,
  quantidade: entradaRepor.shape.quantidade,
  idem,
})
export const entradaAjustarModelo = z.strictObject({
  modelo_id: id,
  estoque_total: entradaAjustar.shape.estoque_total,
  motivo: z.enum(MOTIVOS_DO_AJUSTE).optional(),
})
export const saidaEstoqueDoModelo = z.object({ id, estoque_total: z.int(), disponivel: z.int() })
export const saidaReposicaoDoModelo = saidaEstoqueDoModelo.extend({ repetido: z.boolean() })

// ── Peças comuns às faixas (S-15: o fardo de Baly Limão das faixas de 45, 75 e 200) ─────────────────────────────

/**
 * A peça e as faixas que a levam (1 por concessão). `reservado` conta as concessões não canceladas dessas faixas,
 * inclusive as entregues; `disponivel = estoque_total − reservado` pode ficar negativo (o direito não depende de
 * estoque, 2.5).
 */
export const saidaPecas = z.array(
  z.object({
    id,
    nome: z.string(),
    estoque_total: z.int(),
    reservado: z.int(),
    entregue: z.int(),
    disponivel: z.int(),
    pct_restante: z.number(),
    estado: z.enum(ESTADOS_DO_ESTOQUE),
    faixas: z.array(z.object({ premio_id: id, nome: z.string(), faixa_pontos: z.int(), ativo: z.boolean() })),
  }),
)
export type SaidaPecas = z.output<typeof saidaPecas>

export const entradaReporPeca = z.strictObject({
  peca_id: id,
  quantidade: entradaRepor.shape.quantidade,
  idem,
})
export const entradaAjustarPeca = z.strictObject({
  peca_id: id,
  estoque_total: entradaAjustar.shape.estoque_total,
  motivo: z.enum(MOTIVOS_DO_AJUSTE).optional(),
})
export const saidaEstoqueDaPeca = saidaEstoque.extend({ id })
export const saidaReposicaoDaPeca = saidaEstoqueDaPeca.extend({ repetido: z.boolean() })

// ── Produtos da equipe (G1 a G3) ────────────────────────────────────────────────────────────────────────────────

export const esquemaSku = z.string({ error: 'sku_inexistente' }).regex(/^[a-z][a-z0-9_]{1,30}$/, {
  error: 'sku_inexistente',
})

export const saidaProdutosEquipe = z.array(
  z.object({
    sku: z.string(),
    nome: z.string(),
    embalagem: z.string(),
    pontos: z.int(),
    acelerador: z.boolean(),
    ativo: z.boolean(),
    qtd_alerta: z.int(),
    ordem: z.int(),
    imagem_url: z.string().nullable(),
    pontos_alterados: z.object({ em: ts, por: z.string().nullable() }).nullable(),
  }),
)
export type SaidaProdutosEquipe = z.output<typeof saidaProdutosEquipe>

export const entradaPontosDoProduto = z.strictObject({
  sku: esquemaSku,
  pontos: z
    .int({ error: 'pontos_invalidos' })
    .min(1, { error: 'pontos_invalidos' })
    .max(1000, { error: 'pontos_invalidos' }),
})

export const saidaPontosDoProduto = z.object({
  sku: z.string(),
  pontos_antes: z.int(),
  pontos_depois: z.int(),
  vale_desde: ts,
})

export const entradaSku = z.strictObject({ sku: esquemaSku })

export const saidaHistoricoDePontos = z.array(
  z.object({ pontos_antes: z.int(), pontos_depois: z.int(), por: z.string().nullable(), em: ts }),
)

export const saidaProdutoAtivo = z.object({ sku: z.string(), ativo: z.boolean() })

/**
 * Um texto do produto com espaços nas pontas e repetidos tirados (o banco faz o mesmo), entre `min` e `max` caracteres
 * e sem caractere de controle; qualquer falha vira o mesmo `codigo`.
 */
function textoDoProduto(
  codigo: 'nome_do_produto_invalido' | 'embalagem_do_produto_invalida',
  min: number,
  max: number,
) {
  return z
    .string({ error: codigo })
    .max(200, { error: codigo })
    .transform((texto) => texto.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(min, { error: codigo })
        .max(max, { error: codigo })
        .regex(/^\P{Cc}*$/u, { error: codigo }),
    )
}

/** O nome do produto: de 2 a 80 caracteres, como a tabela. */
const nomeDoProduto = textoDoProduto('nome_do_produto_invalido', 2, 80)

/**
 * Mudar o nome do produto (09/11): só o nome, a embalagem fica. Espaços nas pontas e repetidos saem (o banco faz o
 * mesmo); de 2 a 80 caracteres, como a tabela, e sem caractere de controle.
 */
export const entradaNomeDoProduto = z.strictObject({ sku: esquemaSku, nome: nomeDoProduto })

export const saidaNomeDoProduto = z.object({ sku: z.string(), nome_antes: z.string(), nome_depois: z.string() })

/**
 * S-17 (26/11): editar o nome e a embalagem do produto de uma vez. A embalagem (473 ml, 2 L…) tem de 1 a 40
 * caracteres, como a tabela; as mesmas regras de espaço e de caractere de controle do nome.
 */
export const entradaEditarProduto = z.strictObject({
  sku: esquemaSku,
  nome: nomeDoProduto,
  embalagem: textoDoProduto('embalagem_do_produto_invalida', 1, 40),
})

export const saidaEditarProduto = z.object({
  sku: z.string(),
  nome_antes: z.string(),
  nome_depois: z.string(),
  embalagem_antes: z.string(),
  embalagem_depois: z.string(),
})

// ── Prêmios (G5 a G7 e apagar) ──────────────────────────────────────────────────────────────────────────────────

const nomeDoPremio = z.string().trim().min(2).max(80)
const faixaPontos = z.int().min(1).max(100_000)
/** Reais com até 2 casas (centavos inteiros). */
const valorMercado = z
  .number()
  .min(0)
  .max(99_999.99)
  .refine((valor) => Math.abs(Math.round(valor * 100) - valor * 100) < 1e-6)
const ordem = z.int().min(0).max(100_000)

export const entradaCriarPremio = z.strictObject({
  nome: nomeDoPremio,
  faixa_pontos: faixaPontos,
  modelo: nomeDoPremio,
  valor_mercado: valorMercado,
  estoque_inicial: z.int().min(0).max(1_000_000),
  ordem: ordem.optional(),
  idem,
})

/** brindes_especificacao: até 600 caracteres (o banco conta pontos de código; aqui, unidades UTF-16: mais estrito). */
export const DESCRICAO_DO_PREMIO_MAXIMA = 600

const DESCRICAO_INVALIDA = { error: 'descricao_invalida' } as const

/**
 * Descrição da faixa: texto simples. CR e CRLF viram LF; espaços e quebras de linha nas pontas saem; **vazio = tirar a
 * descrição**. Recusa `<` e `>` (nada que pareça HTML) e caractere de controle além da quebra de linha. O banco confere
 * de novo (`private.descricao_do_premio_valida`, também no CHECK da tabela). Puro: a tela pré-valida com o mesmo.
 */
export const esquemaDescricaoDoPremio = z
  .string(DESCRICAO_INVALIDA)
  .transform((texto) => texto.replace(/\r\n?/g, '\n').replace(/^[ \n]+|[ \n]+$/g, ''))
  .pipe(
    z
      .string()
      .max(DESCRICAO_DO_PREMIO_MAXIMA, DESCRICAO_INVALIDA)
      .refine((texto) => !/[<>]/.test(texto), DESCRICAO_INVALIDA)
      .refine((texto) => !/[^\P{Cc}\n]/u.test(texto), DESCRICAO_INVALIDA),
  )

export const entradaEditarPremio = z
  .strictObject({
    id,
    nome: nomeDoPremio.optional(),
    faixa_pontos: faixaPontos.optional(),
    modelo: nomeDoPremio.optional(),
    valor_mercado: valorMercado.optional(),
    ordem: ordem.optional(),
    /** Vazio tira a descrição; editável mesmo com brinde concedido (nome e modelo, não). */
    descricao: esquemaDescricaoDoPremio.optional(),
  })
  .refine((d) =>
    [d.nome, d.faixa_pontos, d.modelo, d.valor_mercado, d.ordem, d.descricao].some((campo) => campo !== undefined),
  )

export const saidaPremioId = z.object({ id })
/** G5: o prêmio nasce inativo; `repetido` = o mesmo `idem` já tinha criado este prêmio (P-130). */
export const saidaPremioCriado = z.object({ id, ativo: z.literal(false), repetido: z.boolean() })
/** S-09: ativar concede a faixa, em lote, a quem já tem o acumulado; `restantes` > 0 pede outra chamada. */
export const saidaPremioAtivo = z.object({
  id,
  ativo: z.boolean(),
  retroativos: z.object({ concedidos: z.int().min(0), restantes: z.int().min(0) }),
})
export const saidaPremioApagado = z.object({ id, apagado: z.literal(true) })

// ── Foto do brinde (brindes_especificacao) ─────────────────────────────────────────────────────────────────────

/** Lado maior da foto do brinde: o navegador do administrador comprime até aqui; o servidor recusa acima. */
export const PREMIO_FOTO_LADO_MAXIMO = 1600
/** 1 MB: o mesmo limite dos buckets `premios-upload` e `premios` e da `set_reward_image`. */
export const PREMIO_FOTO_MAX_BYTES = 1_048_576

/** `premios imagem url`: a faixa; o caminho nasce no banco. */
export const entradaPedirUploadImagem = z.strictObject({ id })

export const saidaPedirUploadImagem = z.object({
  upload_id: z.uuid(),
  /** URL assinada de uso único (nunca registrada nem impressa); PUT direto do navegador, sem cookie. */
  url_upload: z.url(),
  max_bytes: z.int().positive(),
  lado_maximo: z.int().positive(),
  tipo: z.literal('image/jpeg'),
  expira_em: ts,
})
export type SaidaPedirUploadImagem = z.output<typeof saidaPedirUploadImagem>

/** `premios imagem processar`: só o `upload_id` devolvido pelo pedido. */
export const entradaProcessarImagem = z.strictObject({ upload_id: z.uuid() })

export const saidaProcessarImagem = z.object({
  id,
  /** URL pública da foto nova (bucket `premios`). */
  imagem_url: z.string().nullable(),
  bytes_final: z.int().positive(),
  metadados_removidos: z.literal(true),
})
export type SaidaProcessarImagem = z.output<typeof saidaProcessarImagem>

/** `premios imagem remover`: a faixa fica sem foto (`removida` falso: já estava sem). */
export const saidaRemoverImagem = z.object({ id, removida: z.boolean() })
export type SaidaRemoverImagem = z.output<typeof saidaRemoverImagem>

/** S-32 (P-397): a situação do filtro da tela; sem ela, todas as da logística. */
export const entradaPlanilha = z.strictObject({ status: z.enum(STATUS_DA_LOGISTICA).optional() })

/** S-19 (P-341): a planilha da logística, pronta para baixar (o CSV, quantas linhas, se cortou e o nome do arquivo). */
export const saidaPlanilha = z.object({
  csv: z.string(),
  linhas: z.int().min(0),
  cortado: z.boolean(),
  arquivo: z.string(),
})
export type SaidaPlanilha = z.output<typeof saidaPlanilha>

// ── S-22 (P-346, 26/11): um envio só por pessoa em Entregas ─────────────────────────────────────────────────────────

/** A lista por envio: uma linha por grupo (dono, situação, entrega, endereço e rastreio). */
export const saidaLogisticaEnvios = z.object({
  itens: z.array(
    z.object({
      /** A cabeça do grupo (o brinde de menor id): o link para o detalhe e o cursor. */
      id,
      /** Nome abreviado ("Juliana P."): o completo só no `logistica ver`. */
      participante: z.string(),
      status: z.enum(STATUS_DO_RESGATE),
      rastreio: z.string().nullable(),
      brindes: z.array(z.object({ id, protocolo: z.string(), modelo: z.string(), pontos: z.int() })).min(1),
      /** O desbloqueio e a liberação mais antigos, e o prazo que vence primeiro. */
      em: ts,
      origem: z.enum(ORIGENS_DO_RESGATE),
      confirmado_em: ts.nullable(),
      prazo_postagem_ate: ts.nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})
export type SaidaLogisticaEnvios = z.output<typeof saidaLogisticaEnvios>

/** O envio de um brinde (em preparo: aprovados e separados do mesmo endereço; enviado: o mesmo rastreio). */
export const saidaLogisticaEnvio = z.object({
  id,
  brindes: z
    .array(
      z.object({
        id,
        protocolo: z.string(),
        status: z.enum(STATUS_DO_RESGATE),
        pontos: z.int(),
        entrega: z.enum(['casa', 'retirada']),
        premio: z.object({ nome: z.string(), modelo: z.string() }),
        /** S-13: faixa de ioiô (a separação pede o modelo). */
        por_modelo: z.boolean(),
        modelo_escolhido: z.object({ id, nome: z.string() }).nullable(),
        rastreio: z.string().nullable(),
        rastreio_url: z.string().nullable(),
        confirmado_em: ts.nullable(),
        prazo_postagem_ate: ts.nullable(),
        atrasado: z.boolean(),
      }),
    )
    .min(1),
  /** Os modelos com saldo, quando há ioiô a separar. */
  modelos_disponiveis: z.array(z.object({ id, nome: z.string(), disponivel: z.int() })),
})
export type SaidaLogisticaEnvio = z.output<typeof saidaLogisticaEnvio>

/** Avançar o envio: de 1 a 20 pedidos, para a mesma situação (o banco confere dono, situação, entrega e endereço). */
export const entradaAvancarEnvio = z.strictObject({
  ids: idsDoGrupo,
  para: z.enum(['separado', 'enviado', 'entregue']),
  /** S-16: no envio, o código e o link (os mesmos para o envio todo). */
  rastreio: codigoDeRastreio.optional(),
  rastreio_url: linkDeRastreio.optional(),
  /** S-13: na separação, o modelo de cada ioiô (id do pedido → id do modelo). */
  modelos: z.record(z.string().regex(/^[1-9]\d{0,11}$/), id).optional(),
})
export const saidaAvancarEnvio = z.object({
  ids: z.array(id).min(1),
  status: z.enum(['separado', 'enviado', 'entregue']),
  rastreio: z.string().nullable(),
  rastreio_url: z.string().nullable(),
})
