import { z } from 'zod'
import {
  esquemaCodigo,
  esquemaCpf,
  esquemaEmail,
  esquemaNome,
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

export const saidaLgpdListar = z.object({
  itens: z.array(saidaPedidoLgpdItem),
  proximo_cursor: z.string().nullable(),
})
