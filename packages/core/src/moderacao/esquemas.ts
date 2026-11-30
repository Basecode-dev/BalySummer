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

/**
 * S-24 (27/11, decisão do responsável com a Baly): o motivo interno da recusa, numa lista curta que só a equipe vê. O
 * participante continua com o motivo genérico (`TEXTO_DA_RECUSA`). Os textos são os de `private.texto_do_motivo_interno`
 * (migração `planilha_de_participantes`). "Suspeita de fraude" não sinaliza a conta.
 */
export const MOTIVOS_INTERNOS = ['itens', 'foto', 'periodo', 'fraude', 'produto', 'outro'] as const
export type MotivoInterno = (typeof MOTIVOS_INTERNOS)[number]
export const TEXTOS_DOS_MOTIVOS_INTERNOS = {
  itens: 'Itens não conferem com o cupom',
  foto: 'Foto ilegível ou cortada',
  periodo: 'Cupom fora do período',
  fraude: 'Suspeita de fraude',
  produto: 'Produto não participante',
  outro: 'Outro',
} as const satisfies Record<MotivoInterno, string>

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
const itensCorrigidos = z
  .array(itemCorrigido)
  .min(1)
  .max(50)
  .refine((lista) => semRepeticao(lista.map(({ sku }) => sku)), { error: 'correcao_invalida' })

/**
 * M9 a M12: uma decisão só, com o resultado da página ligado a ela (§4.5): `confere` só com aprovar ou corrigir,
 * `diverge` só com reprovar, `nao_consegui` só com liberar (adiar). Aprovar com `diverge` é `entrada_invalida` (M9).
 */
export const entradaDecidir = z.discriminatedUnion('decisao', [
  z.strictObject({ id: idDoCupom, decisao: z.literal('aprovar'), pagina: z.literal('confere').optional() }),
  z.strictObject({
    id: idDoCupom,
    decisao: z.literal('corrigir'),
    itens: itensCorrigidos,
    pagina: z.literal('confere').optional(),
  }),
  // S-24: a recusa leva o motivo interno da lista; o genérico que o participante vê é o banco que escolhe.
  z.strictObject({
    id: idDoCupom,
    decisao: z.literal('reprovar'),
    motivo: z.enum(MOTIVOS_INTERNOS, { error: 'motivo_obrigatorio' }),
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
const sinalDoCupom = z.object({
  codigo: z.enum(SINAIS),
  gravidade: z.enum(['alerta', 'info']),
  params: z.record(z.string(), parametroDoSinal),
})
const itemDoCupom = z.object({
  sku: z.string(),
  nome: z.string(),
  embalagem: z.string(),
  qtd: contagem,
  pontos_unit: contagem,
  pontos: contagem,
  acima_limite: z.boolean(),
})

/** S-14: corrigido pelo participante depois de devolvido (os itens e pontos de antes e se veio foto nova). */
const correcaoDoCupom = z.object({
  motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
  devolvido_em: ts,
  corrigido_em: ts,
  pontos_antes: contagem,
  foto_nova: z.boolean(),
  itens_antes: z.array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), qtd: contagem })),
})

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
  itens: z.array(itemDoCupom),
  pontos_declarados: contagem,
  teto: z.object({ de: contagem, para: contagem }).nullable(),
  fotos: z.array(z.object({ foto_id: z.string(), ordem: contagem })),
  sinais: z.array(sinalDoCupom),
  pagina: z.object({ obrigatoria: z.boolean(), url: z.string().nullable() }),
  correcao: correcaoDoCupom.nullable(),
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

/** M9 a M12. S-24: na recusa, o motivo interno que ficou gravado. */
export const saidaDecisao = z.object({
  id: idDoCupom,
  status: z.enum(['aprovado', 'reprovado', 'em_analise']),
  pontos_creditados: contagem.optional(),
  permite_reenvio: z.boolean().optional(),
  motivo_interno: z.enum(MOTIVOS_INTERNOS).optional(),
})

// ── S-24: a planilha de participantes e a reavaliação pela gestão ─────────────────────────────────────────────────

/** Os papéis da equipe como aparecem nas leituras da planilha (quem decidiu, quem devolveu, quem reavaliou). */
export const PAPEIS_DA_EQUIPE = ['auditor', 'logistica', 'gestao', 'leitura'] as const
export type PapelDaEquipe = (typeof PAPEIS_DA_EQUIPE)[number]
export const ROTULOS_DOS_PAPEIS = {
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
} as const satisfies Record<PapelDaEquipe, string>

// ── S-27: o celular da busca (puro, para o núcleo e a tela) ──────────────────────────────────────────────────────

/**
 * O que sai do texto antes de olhar os dígitos: espaços, parênteses, ponto, `+`, os traços (inclusive os Unicode) e os
 * caracteres invisíveis de formatação que o WhatsApp põe em volta do número copiado (`\p{Cf}`, como U+202A e U+200E).
 */
const SEPARADORES_DO_CELULAR = /[\s().+\-\u2010-\u2015\u2212\p{Cf}]/gu

/** O termo tem cara de celular (só dígitos e separadores, de 10 a 13 dígitos)? Senão, é nome (o nome nunca tem dígito). */
export function pareceCelular(texto: string): boolean {
  return /^\d{10,13}$/.test(texto.replace(SEPARADORES_DO_CELULAR, ''))
}

/**
 * O celular que a equipe digita na busca, nos 11 dígitos do cadastro (DDD, 9 e o número). Tira os separadores; tira o
 * 55 do país (12 ou 13 dígitos) e o zero do DDD (`048…`); o número do WhatsApp sem o 9 (10 dígitos) ganha o 9 só quando
 * o número começa de 6 a 9 (os celulares antigos): um fixo nunca vira o celular de outra pessoa (escolha deliberada:
 * um celular antigo que começasse de 1 a 5 precisa ser digitado com o 9). Fora disso, `null`.
 */
export function celularDaBusca(texto: string): string | null {
  let d = texto.replace(SEPARADORES_DO_CELULAR, '')
  if (!/^\d+$/.test(d)) return null
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2)
  if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1)
  if (d.length === 10 && /^[1-9]{2}[6-9]/.test(d)) d = `${d.slice(0, 2)}9${d.slice(2)}`
  return /^[1-9]{2}9\d{8}$/.test(d) ? d : null
}

/** A busca pelo nome: de 3 a 60 caracteres depois de aparar (o banco confere de novo e escapa `%`, `_` e a barra). */
export const BUSCA_MINIMA = 3
export const BUSCA_MAXIMA = 60
/** Uma página da planilha e dos cupons da pessoa (o banco limita a 50). */
export const PAGINA_DA_PLANILHA = 50

/** Rótulos das ações do histórico do cupom (as palavras da tela Auditoria); ação nova vira a frase do código. */
const ROTULOS_DO_HISTORICO: Readonly<Record<string, string>> = {
  cupom_recebido: 'Cupom recebido',
  cupom_aprovado: 'Cupom validado',
  cupom_reprovado: 'Cupom recusado',
  cupom_liberado: 'Cupom devolvido à fila',
  cupom_devolvido: 'Cupom devolvido para correção',
  cupom_corrigido: 'Cupom corrigido pelo participante',
  cupom_aberto_por_protocolo: 'Cupom aberto por protocolo',
  cupom_motivo_interno: 'Motivo interno da recusa',
  cupom_reavaliado: 'Cupom reavaliado pela gestão',
  cupom_corrigido_gestao: 'Pontos corrigidos pela gestão',
  ficha_aberta: 'Ficha aberta',
  conflito_interesse_barrado: 'Conflito de interesse barrado',
  teto_decisoes_atingido: 'Limite de decisões por hora',
}

export function rotuloDaAcaoDoCupom(acao: string): string {
  const conhecido = Object.hasOwn(ROTULOS_DO_HISTORICO, acao) ? ROTULOS_DO_HISTORICO[acao] : undefined
  if (conhecido !== undefined) return conhecido
  const frase = acao.replace(/_/g, ' ').trim()
  return frase === '' ? acao : frase.charAt(0).toUpperCase() + frase.slice(1)
}

export const ROTULOS_DA_REAVALIACAO = {
  aprovar: 'Aprovado na reavaliação',
  corrigir: 'Aprovado com correção na reavaliação',
} as const

const justificativaDaGestao = z
  .string({ error: 'motivo_obrigatorio' })
  .trim()
  .min(MOTIVO_MINIMO, { error: 'motivo_obrigatorio' })
  .max(MOTIVO_MAXIMO, { error: 'motivo_obrigatorio' })

/**
 * `participantes listar`: todos, ou só os que têm o trecho no nome. O cursor é opaco (carrega o nome: nunca vai para a
 * URL nem para o registro).
 */
export const entradaParticipantesListar = z.strictObject({
  busca: z
    .string()
    .trim()
    .min(BUSCA_MINIMA, { error: 'entrada_invalida' })
    .max(BUSCA_MAXIMA, { error: 'entrada_invalida' })
    .optional(),
  cursor: z.string().max(800).optional(),
})

/** `participantes ver`: a pessoa pelo id da planilha; o cursor é o dos cupons dela. */
export const entradaParticipantesVer = z.strictObject({
  id: z.uuid().transform((valor) => valor.toLowerCase()),
  cursor: z.string().max(200).optional(),
})

/** `participantes cupom`: o cupom em qualquer situação, pelo protocolo. */
export const entradaParticipantesCupom = z.strictObject({ protocolo })

/** `participantes foto`: uma foto em uso do cupom, pedida de novo a cada exibição (URL de 60 s). */
export const entradaParticipantesFoto = z.strictObject({ protocolo, foto_id: fotoId })

/**
 * `participantes reavaliar` (só a gestão): o recusado vira aprovado (`aprovar`) ou corrigido só para menos
 * (`corrigir`), com a página oficial quando obrigatória e a justificativa de 10 a 200 caracteres (fica fora da
 * auditoria; a tela mostra "Não escreva dados pessoais"). Pontos, status e crédito são do banco.
 */
export const entradaReavaliar = z.discriminatedUnion('decisao', [
  z.strictObject({
    protocolo,
    decisao: z.literal('aprovar'),
    pagina: z.literal('confere').optional(),
    justificativa: justificativaDaGestao,
  }),
  z.strictObject({
    protocolo,
    decisao: z.literal('corrigir'),
    itens: itensCorrigidos,
    pagina: z.literal('confere').optional(),
    justificativa: justificativaDaGestao,
  }),
])

/**
 * S-26 `participantes corrigir-pontos` (só a gestão): os itens do cupom aprovado como estão na foto (de 0 a 50,
 * produtos ativos do catálogo, sem repetir, de 1 a 99 unidades; a lista vazia zera e estorna o cupom) e a justificativa
 * de 10 a 200 caracteres (fica fora da auditoria). Os pontos de cada produto, o lançamento e os brindes são do banco.
 */
export const entradaCorrigirPontos = z.strictObject({
  protocolo,
  itens: z
    .array(z.strictObject({ sku: z.string().regex(REGEX_SKU), qtd: z.int().min(1).max(99) }))
    .max(50)
    .refine((lista) => semRepeticao(lista.map(({ sku }) => sku)), { error: 'correcao_invalida' }),
  justificativa: justificativaDaGestao,
})

export const DIRECOES_DA_CORRECAO = ['mais', 'menos'] as const

const situacaoDaConta = z.enum(SITUACOES_DA_CONTA)
const motivoInterno = z.object({ codigo: z.enum(MOTIVOS_INTERNOS), texto: z.string() })
const pessoaDaEquipe = z.object({
  nome: z.string().nullable(),
  papel: z.enum(PAPEIS_DA_EQUIPE),
  papel_texto: z.string(),
})

/** Uma pessoa da planilha. Nunca: CPF inteiro, e-mail, celular, endereço, aparelho, IP. */
const linhaDaPlanilha = z.object({
  id: z.uuid(),
  nome: z.string(),
  cpf: z.string(),
  uf: z.string().nullable(),
  situacao: situacaoDaConta,
  cadastro_em: ts,
  cupons: contagem,
})

export const saidaParticipantesListar = z.object({
  itens: z.array(linhaDaPlanilha),
  proximo_cursor: z.string().nullable(),
})

export const saidaParticipantesVer = z.object({
  participante: linhaDaPlanilha,
  cupons: z.object({
    itens: z.array(
      z.object({
        id: idDoCupom,
        protocolo: z.string(),
        status: z.enum(STATUS_DO_CUPOM),
        enviado_em: ts,
        decidido_em: ts.nullable(),
        pontos_declarados: contagem,
        pontos_aprovados: contagem.nullable(),
        motivo_interno: motivoInterno.nullable(),
        reavaliado: z.boolean(),
      }),
    ),
    proximo_cursor: z.string().nullable(),
  }),
})

/**
 * `participantes cupom`: o conteúdo da moderação (itens, pontos, sinais, risco, página oficial, correção) mais a
 * devolução, quem decidiu, os motivos (o que o participante vê e o interno), a reavaliação e o histórico, com os
 * rótulos de tela. A chave sai inteira (o "Copiar chave"; a CLI mostra os 6 últimos). Nunca: caminho ou URL da foto,
 * `*_enc`, CPF inteiro, e-mail, celular, endereço, aparelho, IP.
 */
export const saidaCupomDaEquipe = z.object({
  id: idDoCupom,
  protocolo: z.string(),
  status: z.enum(STATUS_DO_CUPOM),
  status_texto: z.string(),
  enviado_em: ts,
  emissao: z.string(),
  chave: z.string(),
  modelo: z.enum(['nfce', 'nfe']),
  reenvio_de: z.string().nullable(),
  /** O reenvio deste cupom, se o participante já reenviou (então não se reavalia). */
  reenviado_como: z.string().nullable(),
  participante: z.object({
    id: z.uuid(),
    /** Nulo: dados excluídos a pedido do titular (LGPD). */
    nome: z.string().nullable(),
    cpf: z.string(),
    uf: z.string().nullable(),
    situacao: situacaoDaConta,
    situacao_texto: z.string(),
    conta_dias: contagem,
    email_confirmado_dias: contagem.nullable(),
    cupons_aprovados: contagem,
    anonimizado: z.boolean(),
  }),
  loja: z.object({ cnpj: z.string(), nome: z.string().nullable(), cidade: z.string().nullable(), uf: z.string() }),
  risco: z.int().min(0).max(100),
  sinais: z.array(sinalDoCupom.extend({ texto: z.string() })),
  pontos_declarados: contagem,
  pontos_aprovados: contagem.nullable(),
  pontos_creditados: contagem.nullable(),
  corrigido: z.boolean(),
  itens: z.array(itemDoCupom.extend({ qtd_aprovada: contagem.nullable() })),
  teto: z.object({ de: contagem, para: contagem }).nullable(),
  fotos: z.array(z.object({ foto_id: z.string(), ordem: contagem })),
  pagina: z.object({
    obrigatoria: z.boolean(),
    url: z.string().nullable(),
    resultado: z.enum(PAGINAS).nullable(),
    resultado_texto: z.string().nullable(),
    /**
     * A reavaliação só aprova com o "confere" de quem reavalia (a página obrigatória, ou registrada como "diverge" na
     * recusa). Calculado no banco, com a regra da `reapprove_receipt`.
     */
    exigida_na_reavaliacao: z.boolean(),
  }),
  /** Em análise e reservado por alguém da moderação: até quando. */
  reservado_ate: ts.nullable(),
  correcao: correcaoDoCupom.nullable(),
  devolucao: z
    .object({
      motivo: z.enum(MOTIVOS_DA_DEVOLUCAO),
      texto: z.string(),
      status_anterior: z.enum(['em_analise', 'reprovado']),
      por: pessoaDaEquipe.nullable(),
      devolvido_em: ts,
      corrigido_em: ts.nullable(),
      justificativa: z.string().nullable(),
    })
    .nullable(),
  decidido_por: pessoaDaEquipe.nullable(),
  decidido_em: ts.nullable(),
  /** O motivo que o participante vê (o genérico), só no recusado. */
  motivo_recusa: z.string().nullable(),
  motivo_interno: motivoInterno.nullable(),
  reavaliacao: z
    .object({
      decisao: z.enum(['aprovar', 'corrigir']),
      decisao_texto: z.string(),
      justificativa: z.string(),
      por: pessoaDaEquipe.nullable(),
      em: ts,
      recusado_por: pessoaDaEquipe.nullable(),
      recusado_em: ts,
      motivo_interno_antes: motivoInterno.nullable(),
    })
    .nullable(),
  historico: z.array(
    z.object({
      em: ts,
      acao: z.string(),
      rotulo: z.string(),
      autor: z.object({
        tipo: z.enum(['equipe', 'participante', 'sistema']),
        nome: z.string().nullable(),
        papel: z.enum(PAPEIS_DA_EQUIPE).nullable(),
        texto: z.string(),
      }),
      dados: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    }),
  ),
  /**
   * O quadro "Reavaliar", calculado no banco com as condições da `reapprove_receipt`: o recusado sem reenvio, com a
   * chave livre, de conta ativa e não impedida. Só a gestão reavalia (a tela confere o papel pelo `admin eu`); a foto
   * vista, o teto de decisões e a página o banco confere na hora.
   */
  pode_reavaliar: z.boolean(),
  /**
   * O quadro "Devolver para correção" (S-14), calculado no banco com as condições da `return_rejected_receipt`: o
   * recusado que prende a chave, sem reenvio nem devolução anterior, de conta nem bloqueada nem anonimizada, antes do
   * fim do cadastro. Só a gestão devolve.
   */
  pode_devolver: z.boolean(),
  /** S-26: a correção dos pontos pela gestão, se houve (com a justificativa e quem corrigiu: só a equipe vê). */
  correcao_gestao: z
    .object({
      direcao: z.enum(DIRECOES_DA_CORRECAO),
      pontos_antes: contagem,
      pontos_depois: contagem,
      creditados_antes: contagem,
      creditados_depois: contagem,
      lancamento: z.int(),
      brindes_concedidos: contagem,
      brindes_cancelados: contagem,
      brindes_mantidos: contagem,
      itens: z.array(itemDoCupom.omit({ acima_limite: true })),
      justificativa: z.string(),
      por: pessoaDaEquipe.nullable(),
      em: ts,
    })
    .nullable(),
  /**
   * S-26: o quadro "Corrigir pontos", calculado no banco com as condições da `correct_approved_receipt`: o aprovado
   * ainda não corrigido, de conta ativa e não impedida. Só a gestão corrige (a tela confere o papel pelo `admin eu`); a
   * foto vista e o teto o banco confere na hora.
   */
  pode_corrigir: z.boolean(),
  /**
   * S-26: a prévia da correção, só para a gestão e só no aprovado ainda não corrigido: os produtos que entram (os ativos
   * e os do cupom, com os pontos deles neste cupom, D14), o acumulado da pessoa, o que este cupom creditou, os tetos (por
   * CPF e por cupom) e os brindes de faixa não cancelados (nome, faixa e situação), para a tela avisar antes de
   * confirmar.
   */
  correcao_previa: z
    .object({
      produtos: z.array(z.object({ sku: z.string(), nome: z.string(), embalagem: z.string(), pontos: contagem })),
      acumulado: contagem,
      creditados: contagem,
      teto: contagem,
      teto_cupom: contagem.nullable(),
      brindes: z.array(z.object({ nome: z.string(), faixa_pontos: contagem, status: z.string() })),
    })
    .nullable(),
})

/**
 * S-27: a preparação da busca por celular (um lote): quantos hashes gravou, quantos celulares não abriram (cifra de
 * outra linha ou fora do formato: ficam para a investigação, sem o número) e quantos faltam.
 */
export const entradaPreparoDosCelulares = z.strictObject({
  /** O cursor do lote anterior (o último perfil lido): o que não abriu não volta a cada lote. */
  depois: z
    .uuid()
    .transform((valor) => valor.toLowerCase())
    .optional(),
})
export const saidaPreparoDosCelulares = z.object({
  gravados: contagem,
  ignorados: contagem,
  faltam: contagem,
  /** O cursor para o próximo lote; nulo quando este lote foi o último. */
  proximo: z.uuid().nullable(),
})
export const entradaCelularesPendentes = z.strictObject({})
/** S-27: quantos perfis com celular ainda não têm o hash (o quadro da gestão na planilha). */
export const saidaCelularesPendentes = z.object({ faltam: contagem })

/** S-26: o resultado da correção, com o lançamento (+N, −N ou 0) e os brindes concedidos, cancelados e mantidos. */
export const saidaCorrecaoDePontos = z.object({
  id: idDoCupom,
  protocolo: z.string(),
  status: z.enum(['aprovado', 'estornado']),
  direcao: z.enum(DIRECOES_DA_CORRECAO),
  pontos_antes: contagem,
  pontos_depois: contagem,
  lancamento: z.int(),
  brindes_concedidos: contagem,
  brindes_cancelados: contagem,
  brindes_mantidos: contagem,
})

export const saidaReavaliacao = z.object({
  id: idDoCupom,
  protocolo: z.string(),
  status: z.literal('aprovado'),
  pontos_aprovados: contagem,
  pontos_creditados: contagem,
  brindes_concedidos: contagem,
  corrigido: z.boolean(),
})

export type EntradaParticipantesListar = z.input<typeof entradaParticipantesListar>
export type EntradaParticipantesVer = z.input<typeof entradaParticipantesVer>
export type EntradaParticipantesCupom = z.input<typeof entradaParticipantesCupom>
export type EntradaParticipantesFoto = z.input<typeof entradaParticipantesFoto>
export type EntradaReavaliar = z.input<typeof entradaReavaliar>
export type SaidaParticipantesListar = z.output<typeof saidaParticipantesListar>
export type SaidaParticipantesVer = z.output<typeof saidaParticipantesVer>
export type SaidaCupomDaEquipe = z.output<typeof saidaCupomDaEquipe>
export type SaidaReavaliacao = z.output<typeof saidaReavaliacao>
export type EntradaCorrigirPontos = z.input<typeof entradaCorrigirPontos>
export type SaidaPreparoDosCelulares = z.output<typeof saidaPreparoDosCelulares>
export type SaidaCelularesPendentes = z.output<typeof saidaCelularesPendentes>
export type SaidaCorrecaoDePontos = z.output<typeof saidaCorrecaoDePontos>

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
