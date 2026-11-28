import { z } from 'zod'
import {
  esquemaCodigo,
  esquemaCpf,
  esquemaEmail,
  esquemaMotivoDaRespostaLgpd,
  esquemaNome,
  esquemaProtocoloLgpd,
  esquemaSenhaDaEquipe,
  saidaPedidoLgpdItem,
  saidaSessao,
} from '../conta/esquemas.ts'
import type { Papel } from '../nucleo/servico.ts'

/**
 * Esquemas da equipe (S-02; CONTRATO-TELAS Q1 a Q6, X2, X3 e W1). Puros: a tela importa os mesmos. O formato das
 * entradas e saídas é o do contrato (a spec manda seguir o contrato onde os dois divergem).
 */

export const PAPEIS = ['auditor', 'logistica', 'gestao', 'leitura'] as const satisfies readonly Papel[]

/** Telas do menu do painel (Q6). Quais valem para cada papel é decidido no banco (`staff_me`, `telas`). */
export const TELAS = [
  'dashboard',
  /** Tela "Resumo" (12/11): indicadores e gráficos; a logística vê só a parte dela. */
  'resumo',
  'moderacao',
  /**
   * S-24 (planilha_de_participantes): os participantes, os cupons de cada um e a reavaliação pela gestão (auditor e
   * gestão). Entra aqui antes do `aplicar`: o `admin eu` recusa tela que não conhece.
   */
  'participantes',
  /** auditoria_resgates (10/11): a conferência dos pedidos de resgate, do auditor. */
  'conferencia',
  'resgates',
  'estoque',
  'catalogo',
  'auditoria',
  'usuarios',
  'lgpd',
  /** S-09: CPFs impedidos, só para o administrador (`adm`). */
  'impedidos',
  /** brindes_especificacao: canal de atendimento (`suporte_url`), só para o administrador (`adm`). */
  'atendimento',
] as const
export type Tela = (typeof TELAS)[number]

/** Código de 6 dígitos do aplicativo autenticador. */
export const esquemaTotp = z.string({ error: 'totp_incorreto' }).regex(/^\d{6}$/, { error: 'totp_incorreto' })

export const esquemaPapel = z.enum(PAPEIS, { error: 'papel_invalido' })

// ── Entradas ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Q1 (Turnstile `admin_entrar`, separado pelo pipeline). */
export const entradaEntrarEquipe = z.strictObject({
  email: esquemaEmail,
  senha: z.string().min(1).max(72),
})

/** Q2: o código do autenticador, com a sessão `aal1` do Q1. */
export const entradaEntrarTotp = z.strictObject({ totp: esquemaTotp })

/** Q4: aceitar o convite (sem Turnstile: o convite tem código, §4.4). */
export const entradaAtivar = z.strictObject({
  email: esquemaEmail,
  codigo: esquemaCodigo,
  senha: esquemaSenhaDaEquipe,
})

/** Q3: `iniciar` (QR uma vez) e `confirmar` (fator do `iniciar` + código). */
export const entradaMfa = z.discriminatedUnion('acao', [
  z.strictObject({ acao: z.literal('iniciar'), nome_fator: z.string().trim().min(1).max(40).optional() }),
  z.strictObject({ acao: z.literal('confirmar'), fator_id: z.uuid(), codigo: esquemaTotp }),
])

/** X2: sem endereço da equipe (R4). */
export const entradaConvidar = z.strictObject({
  email: esquemaEmail,
  cpf: esquemaCpf,
  nome: esquemaNome,
  papel: esquemaPapel,
})

/** X3: dar ou tirar um papel. Uma pessoa tem um papel por vez (`admin_roles.user_id` é a chave). */
/** Reenviar convite (10/11): só o id da pessoa (a tela não tem o CPF de ninguém). */
export const entradaReenviarConvite = z.strictObject({ usuario_id: z.uuid() })

export const entradaPapel = z.strictObject({
  usuario_id: z.uuid(),
  papel: esquemaPapel,
  acao: z.enum(['dar', 'tirar']),
})

// ── Saídas (o que não estiver aqui não sai) ─────────────────────────────────────────────────────────────────────

/** `sessao` é só do adaptador (cookie `HttpOnly`; na CLI, o arquivo da sessão): nunca mostrada. */
export const saidaEntrarEquipe = z.object({
  proximo: z.enum(['totp', 'cadastrar_totp']),
  sessao: saidaSessao,
})

export const saidaEntrarTotp = z.object({ sessao_expira_em: z.string(), sessao: saidaSessao })

export const saidaAtivar = z.object({ proximo: z.literal('cadastrar_totp'), sessao: saidaSessao })

/**
 * O QR em SVG que o `mfa.enroll` do Auth gera (`totp.qr_code`), entregue uma vez. Segredo e URI nunca saem. O SVG do
 * Auth tem um retângulo por módulo: ~400 KB medidos no dev em 25/10 (o teto de 1 MB fica longe dos 4,5 MB da Vercel).
 */
export const saidaMfaIniciar = z.object({
  fator_id: z.uuid(),
  qr_svg: z.string().startsWith('data:image/svg+xml').max(1_000_000),
})

export const saidaMfaConfirmar = z.object({ mfa_ativo: z.literal(true), sessao: saidaSessao })

export const saidaMfa = z.union([saidaMfaIniciar, saidaMfaConfirmar])

export const saidaEu = z.object({
  nome: z.string(),
  papeis: z.array(esquemaPapel),
  /** S-09: administrador (auditor com `admin_roles.adm`): vê a tela `impedidos` com o papel valendo. */
  adm: z.boolean(),
  mfa_ativo: z.boolean(),
  sessao_expira_em: z.string(),
  /** Só as telas que este site conhece: o `eu` descarta as do banco que ele não conhece (rollback do site). */
  telas: z.array(z.enum(TELAS)),
})

export const saidaConvidar = z.object({ convidado: z.literal(true), expira_em: z.string() })

export const saidaPapel = z.object({ papeis: z.array(esquemaPapel) })

/** X1: a equipe, do convite mais novo para o mais antigo (um papel por pessoa, como no Q6). */
export const saidaUsuarios = z.object({
  itens: z.array(
    z.object({
      usuario_id: z.uuid(),
      nome: z.string(),
      email: z.string(),
      papeis: z.array(esquemaPapel),
      situacao: z.enum(['convidado', 'ativo', 'revogado']),
      mfa_ativo: z.boolean(),
      ultimo_acesso_em: z.string().nullable(),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})

// ── Pedidos LGPD da gestão (W1; S-10, 12/11: atendimento pelo painel) ───────────────────────────────────────────

/** Liberar, ver e excluir: só o protocolo (a gestão nunca recebe nem manda `user_id`). */
export const entradaLgpdProtocolo = z.strictObject({ protocolo: esquemaProtocoloLgpd })

/** Responder sem atender (só exclusão): motivo de lista fixa, sem texto livre. */
export const entradaLgpdResponder = z.strictObject({
  protocolo: esquemaProtocoloLgpd,
  motivo: esquemaMotivoDaRespostaLgpd,
})

/**
 * Um pedido na lista da gestão: sem nome, CPF, e-mail nem `user_id`. `prazo_situacao` só no pendente (`vencendo` = o
 * prazo termina em até 3 dias, em destaque; `vencido` = já passou); `null` nos atendidos e respondidos.
 */
export const saidaPedidoLgpdDaGestao = saidaPedidoLgpdItem.extend({
  prazo_situacao: z.enum(['em_dia', 'vencendo', 'vencido']).nullable(),
  executado_em: z.string().nullable(),
  disponivel_ate: z.string().nullable(),
  baixado_em: z.string().nullable(),
  resposta_motivo: esquemaMotivoDaRespostaLgpd.nullable(),
})

/**
 * Um pedido na lista: `a_concluir` = exclusão executada cujo acesso ainda não foi encerrado (o Auth falhou depois de
 * apagar os dados; a gestão repete a exclusão no pedido). A data do fim do login fica só no detalhe.
 */
export const saidaPedidoLgpdDaLista = saidaPedidoLgpdDaGestao.extend({ a_concluir: z.boolean() })

/**
 * Os totais valem para todos os pedidos (o contador do menu), não só para a página: pendentes (vencendo em até 3 dias
 * e vencidos) e `a_concluir`, as exclusões executadas com o acesso ainda não encerrado.
 */
export const saidaLgpdListar = z.object({
  itens: z.array(saidaPedidoLgpdDaLista),
  proximo_cursor: z.string().nullable(),
  pendentes: z.int().min(0),
  vencendo: z.int().min(0),
  vencidos: z.int().min(0),
  a_concluir: z.int().min(0),
})
export type SaidaLgpdListar = z.output<typeof saidaLgpdListar>

export const SITUACOES_DA_CONTA_LGPD = ['ativa', 'sinalizada', 'bloqueada', 'excluida'] as const
export const STATUS_DO_BRINDE_A_CANCELAR = ['disponivel', 'solicitado', 'aprovado', 'separado'] as const

/**
 * O que impede excluir agora (só na exclusão pendente), só por protocolos, na ordem das recusas do banco: conta
 * sinalizada ou bloqueada (só resta responder), acesso do titular ainda não entregue, cupons na fila (`mais`: os que
 * passaram da lista que o banco manda), brindes a caminho.
 */
export const esquemaTravaDaExclusao = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('conta'), conta: z.enum(['sinalizada', 'bloqueada']) }),
  z.object({ tipo: z.literal('acesso_pendente'), protocolo: z.string() }),
  z.object({ tipo: z.literal('cupons_na_fila'), protocolos: z.array(z.string()), mais: z.int().min(0) }),
  z.object({ tipo: z.literal('brindes_a_caminho'), protocolos: z.array(z.string()) }),
])
export type TravaDaExclusao = z.output<typeof esquemaTravaDaExclusao>

/**
 * `admin lgpd ver`: o pedido e, só por protocolos, o que trava ou muda na exclusão. `acoes`: o que a tela oferece
 * (liberar o acesso pendente; excluir a exclusão pendente sem trava; responder a exclusão pendente; concluir a exclusão
 * já executada cujo login ainda não foi encerrado). Quem decide de verdade é o banco, sob trava.
 */
export const saidaLgpdVer = saidaPedidoLgpdDaGestao.extend({
  /** Nome da pessoa da equipe que atendeu (ou respondeu). */
  executado_por_nome: z.string().nullable(),
  login_encerrado_em: z.string().nullable(),
  conta: z.enum(SITUACOES_DA_CONTA_LGPD),
  /**
   * Protocolo do pedido de acesso do mesmo titular ainda não entregue: pendente, ou liberado e não baixado dentro do
   * prazo. A exclusão espera (depois dela o titular não entra para baixar).
   */
  acesso_pendente: z.string().nullable(),
  cupons_na_fila: z.array(z.string()),
  cupons_na_fila_total: z.int().min(0),
  brindes_a_caminho: z.array(z.string()),
  brindes_a_cancelar: z.array(z.object({ protocolo: z.string(), status: z.enum(STATUS_DO_BRINDE_A_CANCELAR) })),
  brindes_entregues: z.int().min(0),
  /** O que impede excluir agora (vazio fora da exclusão pendente); com alguma, `acoes.excluir` é `false`. */
  travas: z.array(esquemaTravaDaExclusao),
  acoes: z.object({
    liberar: z.boolean(),
    excluir: z.boolean(),
    concluir_exclusao: z.boolean(),
    responder: z.boolean(),
  }),
})
export type SaidaLgpdVer = z.output<typeof saidaLgpdVer>

export const saidaLgpdLiberar = z.object({
  protocolo: z.string(),
  disponivel_ate: z.string(),
  /** Já estava liberado: nada mudou (nem novo e-mail). */
  repetido: z.boolean(),
})

export const saidaLgpdExcluir = z.object({
  protocolo: z.string(),
  /** A exclusão já tinha sido executada: só concluiu o que faltava (o fim do login). */
  repetido: z.boolean(),
  /** Brindes que ainda não tinham saído e foram cancelados. */
  cancelados: z.int().min(0),
  login_encerrado: z.literal(true),
  /**
   * O e-mail da exclusão saiu (sem transporte ou com falha no envio: `false`, e a exclusão segue). null: não tentou, o
   * login já estava encerrado.
   */
  email_enviado: z.boolean().nullable(),
})
export type SaidaLgpdExcluir = z.output<typeof saidaLgpdExcluir>

export const saidaLgpdResponder = z.object({ protocolo: z.string(), motivo: esquemaMotivoDaRespostaLgpd })
