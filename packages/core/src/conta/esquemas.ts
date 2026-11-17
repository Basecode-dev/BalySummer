import { z } from 'zod'
import { cpfValido, normalizarCpf } from '../cripto/cpf.ts'

/**
 * Esquemas da conta (S-01; CONTRATO-TELAS C3, V1, E1 a E3, F2, F3; GUIA-FRONT §5.2). Puros: a tela importa os mesmos
 * para pré-validar, sem duplicar regra. O servidor valida tudo de novo, e a idade é conferida outra vez no banco com
 * o parâmetro `idade_minima`. A mensagem de cada problema é um código do contrato (vira `campos` em
 * `entrada_invalida`).
 */

export const IDADE_MINIMA_PADRAO = 18
export const TAMANHO_DO_CODIGO = 10

/** DDDs em uso no Brasil (Anatel), por UF. A UF do participante sai do DDD do celular, que é opcional (R5). */
const DDDS_POR_UF: Readonly<Record<string, readonly number[]>> = {
  SP: [11, 12, 13, 14, 15, 16, 17, 18, 19],
  RJ: [21, 22, 24],
  ES: [27, 28],
  MG: [31, 32, 33, 34, 35, 37, 38],
  PR: [41, 42, 43, 44, 45, 46],
  SC: [47, 48, 49],
  RS: [51, 53, 54, 55],
  DF: [61],
  GO: [62, 64],
  TO: [63],
  MT: [65, 66],
  MS: [67],
  AC: [68],
  RO: [69],
  BA: [71, 73, 74, 75, 77],
  SE: [79],
  PE: [81, 87],
  AL: [82],
  PB: [83],
  RN: [84],
  CE: [85, 88],
  PI: [86, 89],
  PA: [91, 93, 94],
  AM: [92, 97],
  RR: [95],
  AP: [96],
  MA: [98, 99],
}

const UF_DO_DDD: ReadonlyMap<string, string> = new Map(
  Object.entries(DDDS_POR_UF).flatMap(([uf, ddds]) => ddds.map((ddd) => [String(ddd), uf] as const)),
)

/** UF pelo DDD de um celular já validado (11 dígitos); `null` se o DDD não existe. */
export function ufDoCelular(celular: string): string | null {
  return UF_DO_DDD.get(celular.slice(0, 2)) ?? null
}

const dois = (n: number) => String(n).padStart(2, '0')

/** "Hoje" no fuso de São Paulo, `AAAA-MM-DD` (a idade vale pelo dia de SP, não pelo de UTC). */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora)
  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${parte('year')}-${parte('month')}-${parte('day')}`
}

/**
 * Último dia de nascimento de quem já tem `idade` anos `hoje` (fuso de SP). Como o `date - interval 'N years'` do
 * Postgres: quem nasceu em 29/02 completa a idade em 28/02 nos anos sem 29.
 */
export function nascidoAte(idade: number, hoje: string = hojeEmSaoPaulo()): string {
  const [ano = 0, mes = 1, dia = 1] = hoje.split('-').map(Number)
  const alvo = ano - idade
  const ultimoDiaDoMes = new Date(Date.UTC(alvo, mes, 0)).getUTCDate()
  return `${String(alvo).padStart(4, '0')}-${dois(mes)}-${dois(Math.min(dia, ultimoDiaDoMes))}`
}

function dataValida(dia: string): boolean {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  if (partes === null) return false
  const [ano, mes, d] = [Number(partes[1]), Number(partes[2]), Number(partes[3])]
  const data = new Date(Date.UTC(ano, mes - 1, d))
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === d
}

export const esquemaNome = z
  .string({ error: 'nome_invalido' })
  .trim()
  .min(3, { error: 'nome_invalido' })
  .max(120, { error: 'nome_invalido' })
  .regex(/^\p{L}[\p{L}'’. -]*$/u, { error: 'nome_invalido' })
  .refine((nome) => nome.split(/\s+/).filter((parte) => /\p{L}/u.test(parte)).length >= 2, { error: 'nome_invalido' })
  .transform((nome) => nome.replace(/\s+/g, ' '))

/** Com ou sem máscara; sai só com os 11 dígitos. */
export const esquemaCpf = z
  .string({ error: 'cpf_invalido' })
  .max(14, { error: 'cpf_invalido' })
  .refine(cpfValido, { error: 'cpf_invalido' })
  .transform((cpf) => normalizarCpf(cpf) ?? '')

export function esquemaNascimento(idadeMinima: number = IDADE_MINIMA_PADRAO) {
  return z
    .string({ error: 'nascimento_invalido' })
    .refine(dataValida, { error: 'nascimento_invalido', abort: true })
    .refine((dia) => dia >= '1900-01-01' && dia <= hojeEmSaoPaulo(), { error: 'nascimento_invalido', abort: true })
    .refine((dia) => dia <= nascidoAte(idadeMinima), { error: 'menor_de_idade' })
}

export const esquemaEmail = z
  .string({ error: 'email_invalido' })
  .trim()
  .toLowerCase()
  .max(254, { error: 'email_invalido' })
  .pipe(z.email({ error: 'email_invalido' }))

/** Opcional no cadastro (R5): 11 dígitos, DDD que existe e 9 na frente; aceita a máscara. */
export const esquemaCelular = z
  .string({ error: 'celular_invalido' })
  .max(20, { error: 'celular_invalido' })
  .transform((celular) => celular.replace(/[\s().-]/g, ''))
  .refine((celular) => /^\d{2}9\d{8}$/.test(celular) && ufDoCelular(celular) !== null, { error: 'celular_invalido' })

/** 8 a 72 bytes (o limite do bcrypt do Auth), com letras e números (`letters_digits` do Auth). */
export const esquemaSenha = z
  .string({ error: 'senha_fraca' })
  .min(8, { error: 'senha_fraca' })
  .refine((senha) => new TextEncoder().encode(senha).length <= 72, { error: 'senha_fraca' })
  .refine((senha) => /[A-Za-z]/.test(senha) && /\d/.test(senha), { error: 'senha_fraca' })

/** Equipe (decisão do responsável, 05/11; o texto do convite do colega pede 12): as regras acima, com 12 ou mais. */
export const MINIMO_DA_SENHA_DA_EQUIPE = 12

export const esquemaSenhaDaEquipe = z
  .string({ error: 'senha_fraca_equipe' })
  .min(MINIMO_DA_SENHA_DA_EQUIPE, { error: 'senha_fraca_equipe' })
  .refine((senha) => new TextEncoder().encode(senha).length <= 72, { error: 'senha_fraca_equipe' })
  .refine((senha) => /[A-Za-z]/.test(senha) && /\d/.test(senha), { error: 'senha_fraca_equipe' })

export const esquemaCodigo = z
  .string({ error: 'codigo_incompleto' })
  .regex(new RegExp(`^\\d{${String(TAMANHO_DO_CODIGO)}}$`), { error: 'codigo_incompleto' })

/** Token do cadastro: só o adaptador o guarda (cookie `HttpOnly`; na CLI, o arquivo de sessão). */
export const esquemaTokenCadastro = z.string().min(1).max(1024)

// ── Entradas ────────────────────────────────────────────────────────────────────────────────────────────────────

export const entradaCriar = z.strictObject({
  nome: esquemaNome,
  cpf: esquemaCpf,
  nascimento: esquemaNascimento(),
  email: esquemaEmail,
  celular: esquemaCelular.optional(),
  senha: esquemaSenha,
  aceite_termos: z.literal(true, { error: 'aceite_obrigatorio' }),
  marketing: z.boolean(),
})
export type EntradaCriar = z.infer<typeof entradaCriar>

/** O token vem do cookie (tela) ou do arquivo de sessão (CLI); o e-mail serve quando não há token. */
const tokenOuEmail = {
  token_cadastro: esquemaTokenCadastro.optional(),
  email: esquemaEmail.optional(),
}

function umDosDois(dados: { token_cadastro?: string | undefined; email?: string | undefined }): boolean {
  return (dados.token_cadastro === undefined) !== (dados.email === undefined)
}

export const entradaConfirmar = z.strictObject({ ...tokenOuEmail, codigo: esquemaCodigo }).refine(umDosDois)
export const entradaReenviar = z.strictObject(tokenOuEmail).refine(umDosDois)

export const entradaEntrar = z.strictObject({
  email: esquemaEmail,
  senha: z.string().min(1).max(72),
})

export const entradaRecuperar = z.strictObject({ email: esquemaEmail })

export const entradaRedefinir = z.strictObject({
  email: esquemaEmail,
  codigo: esquemaCodigo,
  senha: esquemaSenha,
})

export const entradaVazia = z.strictObject({})

export const entradaMarketing = z.strictObject({ marketing: z.boolean() })

export const entradaAceitarTermos = z.strictObject({ aceite_termos: z.literal(true, { error: 'aceite_obrigatorio' }) })

export const entradaPedidoLgpd = z.strictObject({ tipo: z.enum(['acesso', 'exclusao']) })

/**
 * S-11 (P-304): o que o participante corrige sozinho no cadastro, além do endereço. CPF (regulamento 5.4: uma conta
 * por CPF) e e-mail (confirmado por código no cadastro) ficam de fora: só pelo atendimento.
 */
export const CAMPOS_ALTERAVEIS = ['nome', 'nascimento', 'celular'] as const
export type CampoAlteravel = (typeof CAMPOS_ALTERAVEIS)[number]

/**
 * `conta dados` (S-11; Turnstile `perfil`, separado pelo pipeline): as regras do cadastro. Nome e nascimento vão
 * sempre (a tela já os mostra preenchidos); sem `celular`, o atual fica (só é trocado, nunca apagado: a entrega do
 * brinde o exige). A idade é conferida de novo no banco com o parâmetro `idade_minima`. A senha é conferida pelo Auth.
 */
export const entradaAlterarDados = z.strictObject({
  nome: esquemaNome,
  nascimento: esquemaNascimento(),
  celular: esquemaCelular.optional(),
  senha: z.string().min(1).max(72),
})
export type EntradaAlterarDados = z.input<typeof entradaAlterarDados>

// ── LGPD (S-01; S-10, 12/11: atendimento pela gestão e cópia dos dados pelo titular) ────────────────────────────────

export const TIPOS_LGPD = ['acesso', 'exclusao'] as const
/** `respondido` (S-10): a exclusão respondida sem atender, com um motivo da lista fixa. */
export const STATUS_LGPD = ['pendente', 'executado', 'respondido'] as const
/** Motivos da resposta sem atender (só exclusão), de lista fixa: sem texto livre (S-10, decisão 3). */
export const MOTIVOS_DA_RESPOSTA_LGPD = ['analise_de_fraude', 'obrigacao_legal'] as const
export type MotivoDaRespostaLgpd = (typeof MOTIVOS_DA_RESPOSTA_LGPD)[number]

/**
 * O que o titular lê no site sobre cada motivo (S-10; textos novos, para aprovação do responsável no PR). O de
 * `analise_de_fraude` é neutro de propósito: não conta a quem frauda que a conta foi sinalizada (o nome curto "Análise
 * de fraude" é só da equipe, no painel).
 */
export const TEXTOS_DOS_MOTIVOS_LGPD = {
  analise_de_fraude:
    'Há uma verificação em andamento na sua participação na promoção. Os dados precisam ser mantidos até ela terminar.',
  obrigacao_legal: 'Os dados precisam ser mantidos para cumprir uma obrigação legal ou regulatória da promoção.',
} as const satisfies Readonly<Record<MotivoDaRespostaLgpd, string>>

export const PROTOCOLO_LGPD = /^LGPD-\d{6,12}$/
export const esquemaProtocoloLgpd = z.string().regex(PROTOCOLO_LGPD)
export const esquemaMotivoDaRespostaLgpd = z.enum(MOTIVOS_DA_RESPOSTA_LGPD)

/** `conta baixar-lgpd` (Turnstile `lgpd_baixar`, separado pelo pipeline): a senha é conferida pelo Auth. */
export const entradaLgpdBaixar = z.strictObject({
  protocolo: esquemaProtocoloLgpd,
  senha: z.string().min(1).max(72),
})

// ── Saídas (o que não estiver aqui não sai) ─────────────────────────────────────────────────────────────────────

/** Sessão do Auth, só para o adaptador gravar (cookie `HttpOnly`; na CLI, o arquivo de sessão). Nunca impressa. */
export const saidaSessao = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expira_em: z.number().int(),
})
export type SessaoDoAuth = z.infer<typeof saidaSessao>

export const saidaCadastroPendente = z.object({
  email: z.string(),
  reenviar_em: z.string(),
  expira_em: z.string(),
  token_cadastro: z.string(),
})

export const saidaContaConfirmada = z.object({ primeiro_nome: z.string(), sessao: saidaSessao })

export const saidaReenvio = z.object({ reenviar_em: z.string(), expira_em: z.string() })

export const saidaRecuperacao = z.object({ reenviar_em: z.string() })

export const saidaVazia = z.object({}).strict()

export const saidaResumo = z.object({
  primeiro_nome: z.string(),
  iniciais: z.string(),
  disponivel: z.number().int(),
  em_analise: z.number().int(),
  nao_lidas: z.number().int(),
  total_cupons: z.number().int(),
  total_resgates: z.number().int(),
  termos_pendentes: z.boolean(),
})

/** F5: aceitar a versão vigente do regulamento e da política de privacidade. */
export const saidaAceitarTermos = z.object({ termos_pendentes: z.literal(false) })

export const saidaPedidoLgpdItem = z.object({
  protocolo: z.string(),
  tipo: z.enum(TIPOS_LGPD),
  status: z.enum(STATUS_LGPD),
  em: z.string(),
  prazo_ate: z.string(),
})

/**
 * `conta lgpd-pedidos` (S-10): o pedido do titular com a liberação, o download e a resposta. `pode_baixar`: acesso
 * liberado e ainda no prazo (o site mostra "Baixar"); o texto do motivo sai de {@link TEXTOS_DOS_MOTIVOS_LGPD}.
 */
export const saidaPedidoLgpdDoTitular = saidaPedidoLgpdItem.extend({
  executado_em: z.string().nullable(),
  disponivel_ate: z.string().nullable(),
  baixado_em: z.string().nullable(),
  resposta_motivo: esquemaMotivoDaRespostaLgpd.nullable(),
  pode_baixar: z.boolean(),
})
export type SaidaPedidoLgpdDoTitular = z.output<typeof saidaPedidoLgpdDoTitular>

export const saidaLgpdPedidos = z.object({ itens: z.array(saidaPedidoLgpdDoTitular) })

export const saidaPerfil = z.object({
  nome: z.string(),
  cpf: z.string().regex(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/),
  nascimento: z.string(),
  email: z.string(),
  celular: z
    .string()
    .regex(/^\(\d{2}\) \d\*{4}-\d{4}$/)
    .nullable(),
  email_confirmado: z.boolean(),
  marketing: z.boolean(),
  pedidos_lgpd: z.array(saidaPedidoLgpdItem),
})

export const saidaMarketing = z.object({ marketing: z.boolean(), registrado_em: z.string() })

/** `conta dados` (S-11): só **quais** campos mudaram, nunca os valores. */
export const saidaAlterarDados = z.object({
  /** Vazio: os dados informados já eram os do cadastro, e nada foi gravado. */
  alterados: z.array(z.enum(CAMPOS_ALTERAVEIS)),
  /**
   * S-12 (regulamento vs3): brindes que esperavam endereço e celular (`disponivel`) e foram liberados para a entrega
   * agora (`solicitado`, prazo de 30 dias a partir daqui), porque o perfil ficou completo.
   */
  brindes_liberados: z.int().min(0),
  /** Brindes em conferência (`solicitado`) que receberam o celular novo. */
  brindes_atualizados: z.int().min(0),
  /** Brindes já com a logística (`aprovado`, `separado`, `enviado`): não mudam; a tela orienta falar com o atendimento. */
  brindes_com_a_logistica: z.int().min(0),
})
export type SaidaAlterarDados = z.output<typeof saidaAlterarDados>

export const saidaPedidoLgpd = z.object({
  protocolo: z.string(),
  tipo: z.enum(['acesso', 'exclusao']),
  status: z.literal('pendente'),
  prazo_ate: z.string(),
})
