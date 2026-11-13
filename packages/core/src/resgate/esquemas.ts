import { z } from 'zod'
import { esquemaCursor } from '../conta/avisos.ts'
import { esquemaCelular } from '../conta/esquemas.ts'
import { UFS } from '../endereco/esquemas.ts'

/**
 * Esquemas do resgate, da logística, do estoque, do catálogo da equipe e dos prêmios (S-07; CONTRATO-TELAS P4, L1 a
 * L5, T1, T2, G1 a G8 e U4). Puros: a tela importa os mesmos para pré-validar. Do cliente nunca vêm `user_id`, custo
 * em pontos, saldo, status, estoque, cifra ou hash do endereço, forma de entrega nem horários.
 */

/** As 27 UFs vêm do endereço (frente U, `@baly/core/endereco/esquemas`): uma lista só para o CEP e o resgate (P-092). */
export { UFS }

/**
 * resgate_confirmado (regulamento novo, 8.6): o brinde da faixa nasce `disponivel` e só vai para a logística quando o
 * participante confirma o resgate (`solicitado`). `aguardando_endereco` é legado (S-09): o banco não o grava mais (a
 * migração resgate_confirmado converteu os que havia); fica no tipo até as telas deixarem de citá-lo.
 */
export const STATUS_DO_RESGATE = [
  'disponivel',
  'aguardando_endereco',
  'solicitado',
  'aprovado',
  'separado',
  'enviado',
  'entregue',
  'cancelado',
] as const
export type StatusDoResgate = (typeof STATUS_DO_RESGATE)[number]

/** O que a logística filtra (L1): só o resgate confirmado entra na fila dela (resgate_confirmado). */
/** auditoria_resgates (10/11): `solicitado` (em conferência) é do auditor; a logística começa no `aprovado`. */
export const STATUS_DA_LOGISTICA = ['aprovado', 'separado', 'enviado', 'entregue', 'cancelado'] as const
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
   * Sempre 0 desde a resgate_confirmado: o endereço do perfil só pré-preenche o resgate e não libera brinde (o
   * participante confirma cada resgate em `resgate.confirmar`). Fica na resposta porque a tela ainda o lê.
   */
  brindes_liberados: z.int().min(0),
  /** S-11: brindes já confirmados e ainda em conferência (`solicitado`, entrega em casa) que receberam o endereço novo. */
  brindes_atualizados: z.int().min(0),
  /**
   * S-11: brindes já com a logística (`aprovado`, `separado`, `enviado`): seguem para o endereço confirmado; a tela diz
   * quantos e orienta falar com o atendimento.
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

/**
 * `resgate confirmar` (regulamento 8.6.1; Turnstile `resgate`, separado pelo pipeline): a concessão `disponivel` do
 * próprio participante, pelo id que a cartela, os prêmios e o histórico mostram. Sem `endereco`, vale o do perfil; o
 * informado sempre vira o endereço do perfil (decisão do responsável de 05/11: como no mockup do colega, sem a escolha).
 * A senha vai de novo (conferida pelo Auth).
 */
export const entradaConfirmarResgate = z.strictObject({
  id,
  endereco: esquemaEndereco.optional(),
  /** Obrigatório (10/11): vira o celular do perfil e vai, cifrado, para a logística. */
  celular: esquemaCelular,
  senha: z.string().min(1).max(72),
})

export const saidaConfirmarResgate = z.object({
  id,
  protocolo: z.string(),
  status: z.literal('solicitado'),
  confirmado_em: ts,
  /** Postagem até esta data: confirmação + 30 dias (regulamento 4.4 e 9.2). */
  prazo_postagem_ate: ts,
  /** O endereço informado virou o do perfil. */
  endereco_salvo: z.boolean(),
  /** Para onde vai o e-mail de confirmação, mascarado (`a***@teste.local`). */
  email: z.string(),
})
export type SaidaConfirmarResgate = z.output<typeof saidaConfirmarResgate>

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
      /** resgate_celular (10/11): a confirmação do participante, de onde contam os 30 dias (a barra do prazo). */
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
  origem: z.enum(ORIGENS_DO_RESGATE),
  prazo_postagem_ate: ts.nullable(),
  atrasado: z.boolean(),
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

export const entradaAvancar = z.strictObject({
  id,
  rastreio: z
    .string({ error: 'rastreio_obrigatorio' })
    .trim()
    .min(3, { error: 'rastreio_obrigatorio' })
    .max(60, { error: 'rastreio_obrigatorio' })
    .refine((rastreio) => !/\p{Cc}/u.test(rastreio), { error: 'rastreio_obrigatorio' })
    .optional(),
})

export const saidaAvancar = z.object({
  id,
  status: z.enum(['separado', 'enviado', 'entregue']),
  rastreio: z.string().nullable(),
})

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
export const entradaDevolver = z.strictObject({
  id,
  texto: z
    .string({ error: 'motivo_obrigatorio' })
    .transform((texto) => texto.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(10, { error: 'motivo_obrigatorio' })
        .max(400, { error: 'motivo_obrigatorio' })
        .refine((texto) => !/\p{Cc}/u.test(texto), { error: 'motivo_obrigatorio' }),
    ),
})
export const saidaDevolver = z.object({ id, status: z.literal('disponivel') })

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
  }),
)
export type SaidaEstoqueListar = z.output<typeof saidaEstoqueListar>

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
 * Mudar o nome do produto (09/11): só o nome, a embalagem fica. Espaços nas pontas e repetidos saem (o banco faz o
 * mesmo); de 2 a 80 caracteres, como a tabela, e sem caractere de controle.
 */
export const entradaNomeDoProduto = z.strictObject({
  sku: esquemaSku,
  nome: z
    .string({ error: 'nome_do_produto_invalido' })
    .max(200, { error: 'nome_do_produto_invalido' })
    .transform((nome) => nome.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(2, { error: 'nome_do_produto_invalido' })
        .max(80, { error: 'nome_do_produto_invalido' })
        .regex(/^\P{Cc}*$/u, { error: 'nome_do_produto_invalido' }),
    ),
})

export const saidaNomeDoProduto = z.object({ sku: z.string(), nome_antes: z.string(), nome_depois: z.string() })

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
