import { z } from 'zod'
import { cursorDoId, esquemaCursor } from '../conta/avisos.ts'
import { entradaVazia, saidaPedidoLgpdItem } from '../conta/esquemas.ts'
import { detalheDoAuth } from '../conta/regras.ts'
import { classificarErroDoAuth, emIso } from '../conta/regras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { linhaDaEquipe } from './comum.ts'
import {
  entradaConvidar,
  entradaPapel,
  entradaReenviarConvite,
  PAPEIS,
  saidaConvidar,
  saidaEu,
  saidaLgpdListar,
  saidaPapel,
  saidaUsuarios,
  TELAS,
} from './esquemas.ts'

/**
 * Serviços da gestão e o `admin eu` (S-02; CONTRATO-TELAS Q6, X2, X3, W1). As funções SQL são da migração
 * `equipe_painel` da frente B (formatos conferidos na branch dela em 25/10).
 */

/**
 * `staff_me(p_user_id, p_session_id)` (frente B): sessão válida (equipe ≤ 8 h) e papel não revogado (senão
 * `not_authenticated` / `forbidden`) → nome, papel, MFA, início e fim da sessão e as telas do papel (vazias sem o
 * papel valendo: `aal1`, TOTP velho ou convite ainda não ativado).
 */
const EU_DO_BANCO = z.object({
  nome: z.string().nullable(),
  papel: z.enum(PAPEIS),
  adm: z.boolean(),
  papel_valido: z.boolean(),
  mfa: z.object({ aal: z.enum(['aal1', 'aal2']), fatores: z.number().int().min(0) }),
  sessao: z.object({ expira_em: z.string() }),
  telas: z.array(z.enum(TELAS)),
})

/**
 * `staff_me` não distingue a sessão encerrada da sessão da equipe vencida (8 h): os dois são `not_authenticated`.
 * Só nessa recusa, o `papel_srv` (com todos os papéis) diz qual foi, para a tela pedir senha e código de novo (Q5).
 */
async function motivoDaSessaoRecusada(ajuda: AjudaComSessao) {
  const papel = await ajuda.sql.chamar('papel_srv', { p_papeis: [...PAPEIS] })
  return falha(!papel.ok && papel.erro === 'sessao_equipe_expirada' ? 'sessao_equipe_expirada' : 'sessao_encerrada')
}

/** `admin eu` (Q6): com `aal1`, telas vazias e "MFA pendente"; sem papel na equipe → `sem_permissao`. */
export const eu = servico({
  nome: 'equipe.eu',
  entrada: entradaVazia,
  saida: saidaEu,
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar('staff_me')
    if (!r.ok) return r.erro === 'sessao_encerrada' ? motivoDaSessaoRecusada(ajuda) : r
    const lido = EU_DO_BANCO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { nome, papel, adm, papel_valido, mfa, sessao, telas } = lido.data
    return ok({
      nome: nome ?? '',
      papeis: [papel],
      adm,
      mfa_ativo: mfa.aal === 'aal2' && mfa.fatores > 0,
      sessao_expira_em: sessao.expira_em,
      telas: papel_valido ? telas : [],
    })
  },
})

/** Convite de 24 h. O usuário que o `inviteUserByEmail` acabou de criar é apagado se o banco não gravar o convite. */
async function apagarConvidadoNovo(
  ajuda: AjudaComSessao,
  usuario: { id: string; created_at?: string; invited_at?: string; email_confirmed_at?: string },
): Promise<void> {
  const criadoEm = Date.parse(usuario.created_at ?? '')
  const novo = Number.isFinite(criadoEm) && Date.now() - criadoEm < 60_000
  if (!novo || usuario.invited_at === undefined || usuario.email_confirmed_at !== undefined) return
  const { error } = await ajuda.auth().admin.deleteUser(usuario.id)
  if (error !== null) ajuda.registrar(detalheDoAuth('deleteUser', error))
}

/** `staff_invite_check` aprovado: convite novo, reenvio de convite (`convite`) ou reativação de revogado (`revogado`). */
const RECONVITE = z.object({
  reconvite: z.enum(['convite', 'revogado']).optional(),
  usuario_id: z.uuid().nullish(),
})

function expiraEm(dados: unknown): string {
  const lido = z.object({ expira_em: z.string() }).safeParse(dados)
  return lido.success ? lido.data.expira_em : emIso(Date.now() + 24 * 3600_000)
}

/**
 * `admin convidar` (X2): só gestão; 10 por hora por gestor, contados pelo `staff_invite_check` (`rate_limited`). `staff_invite_check` → `auth.admin.inviteUserByEmail`
 * (na produção, o código vai pelo SMTP do Auth; no dev, o hook descarta e o código sai por `apps/cli/src/dev/`) →
 * `staff_invite`. O CPF vai ao banco só como HMAC.
 */
export const convidar = servico({
  nome: 'equipe.convidar',
  entrada: entradaConvidar,
  saida: saidaConvidar,
  papeis: ['gestao'],
  erros: ['ja_na_equipe', 'cpf_ja_na_equipe', 'cpf_participante', 'email_indisponivel'],
  executar: async (dados, ajuda) => {
    const cpfHash = ajuda.cripto().hmacCpf(dados.cpf)
    const conferido = await ajuda.sql.chamar(
      'staff_invite_check',
      { p_email: dados.email, p_cpf_hash: cpfHash },
      { ator: 'p_actor' },
    )
    if (!conferido.ok) return conferido
    const reconvite = RECONVITE.safeParse(conferido.dados)
    if (!reconvite.success) return falha('erro_interno')

    // Conta revogada da mesma pessoa (equipe_ajustes): já confirmada no Auth, volta sem novo convite por e-mail; a
    // pessoa entra com a senha dela e confirma o TOTP (staff_activate) dentro de 24 h.
    if (reconvite.data.reconvite === 'revogado') {
      const usuarioId = reconvite.data.usuario_id
      if (usuarioId === null || usuarioId === undefined) return falha('erro_interno')
      const reativado = await ajuda.sql.chamar(
        'staff_invite',
        { p_user_id: usuarioId, p_nome: dados.nome, p_papel: dados.papel, p_cpf_hash: cpfHash },
        { ator: 'p_actor' },
      )
      if (!reativado.ok) return reativado
      return ok({ convidado: true as const, expira_em: expiraEm(reativado.dados) })
    }

    const { data, error } = await ajuda.auth().admin.inviteUserByEmail(dados.email)
    if (error !== null) {
      // Conta já confirmada com este e-mail (participante ou sobra sem perfil): o convite não a toma.
      if (error.code === 'email_exists' || error.code === 'user_already_exists') return falha('email_indisponivel')
      const tipo = classificarErroDoAuth(error)
      if (tipo === 'limite') return falha('limite_excedido')
      if (tipo === 'pausado') return falha('servico_pausado')
      ajuda.registrar(detalheDoAuth('inviteUserByEmail', error))
      return falha('erro_interno')
    }
    const usuario = data.user
    const gravado = await ajuda.sql.chamar(
      'staff_invite',
      { p_user_id: usuario.id, p_nome: dados.nome, p_papel: dados.papel, p_cpf_hash: cpfHash },
      { ator: 'p_actor' },
    )
    if (!gravado.ok) {
      await apagarConvidadoNovo(ajuda, usuario)
      return gravado
    }
    return ok({ convidado: true as const, expira_em: expiraEm(gravado.dados) })
  },
})

const REENVIO = z.object({ ok: z.literal(true), email: z.string().min(3), expira_em: z.string() })

/**
 * `admin reenviar-convite` (10/11, pedido da Baly): o botão "Reenviar convite" da tela Equipe. Só gestão. Recebe só o
 * id da pessoa (a tela não tem o CPF de ninguém): `staff_invite_resend` confere que o convite está pendente (vencido ou
 * não), renova as 24 h, conta no limite dos convites e devolve o e-mail; então `auth.admin.inviteUserByEmail` reenvia o
 * código (o Auth reenvia o convite de quem ainda não confirmou). O e-mail fica só no servidor: não sai na resposta.
 */
export const reenviarConvite = servico({
  nome: 'equipe.reenviarConvite',
  entrada: entradaReenviarConvite,
  saida: saidaConvidar,
  papeis: ['gestao'],
  erros: ['convite_nao_pendente'],
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('staff_invite_resend', { p_user_id: dados.usuario_id }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = REENVIO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { error } = await ajuda.auth().admin.inviteUserByEmail(lido.data.email)
    if (error !== null) {
      // Confirmou o e-mail entre a conferência e o envio: não é mais convite.
      if (error.code === 'email_exists' || error.code === 'user_already_exists') return falha('convite_nao_pendente')
      const tipo = classificarErroDoAuth(error)
      if (tipo === 'limite') return falha('limite_excedido')
      if (tipo === 'pausado') return falha('servico_pausado')
      ajuda.registrar(detalheDoAuth('inviteUserByEmail', error))
      return falha('erro_interno')
    }
    return ok({ convidado: true as const, expira_em: lido.data.expira_em })
  },
})

/**
 * `admin papel` (X3): só gestão; dar troca o papel (uma pessoa tem um papel por vez) e tirar revoga (`nenhum`), com
 * efeito imediato (`private.papel` lê `admin_roles` a cada chamada). `proprio_papel` e `ultimo_gestor` vêm do banco,
 * que trava as linhas da gestão; o próprio papel é recusado também aqui, antes de chamar o banco.
 */
export const definirPapel = servico({
  nome: 'equipe.definirPapel',
  entrada: entradaPapel,
  saida: saidaPapel,
  papeis: ['gestao'],
  erros: ['papel_invalido', 'proprio_papel', 'ultimo_gestor'],
  executar: async (dados, ajuda) => {
    if (dados.usuario_id === ajuda.sessao.user_id) return falha('proprio_papel')
    if (dados.acao === 'tirar') {
      // Tirar só o papel que a pessoa tem agora (a gestão lê todas as linhas pela RLS).
      const linha = await linhaDaEquipe(ajuda, dados.usuario_id)
      if (!linha.ok) return linha
      if (linha.dados?.revogado_em !== null || linha.dados.papel !== dados.papel) {
        return falha('papel_invalido')
      }
    }
    const r = await ajuda.sql.chamar(
      'set_staff_role',
      { p_alvo: dados.usuario_id, p_papel: dados.acao === 'dar' ? dados.papel : 'nenhum' },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    return ok({ papeis: dados.acao === 'dar' ? [dados.papel] : [] })
  },
})

// ── Pedidos LGPD (P-070; S-01 `admin lgpd listar`) ─────────────────────────────────────────────────────────────

export const entradaLgpdListar = z.strictObject({
  cursor: esquemaCursor.optional(),
  limite: z.number().int().min(1).max(200).optional(),
})

const LISTA_LGPD = z.object({
  itens: z.array(saidaPedidoLgpdItem),
  proximo_antes_de: z.number().int().nullable(),
})

/** `admin lgpd listar` (W1): só gestão; 200 por página no máximo; sem nome, CPF, e-mail nem `user_id`. */
export const lgpdListar = servico({
  nome: 'admin.lgpdListar',
  entrada: entradaLgpdListar,
  saida: saidaLgpdListar,
  papeis: ['gestao'],
  // P-107: todo serviço da equipe que lê dado de pessoas registra o acesso (S-08; Marco Civil).
  registrarAcesso: 'admin.lgpdListar',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      'lgpd_requests_list',
      { p_antes_de: dados.cursor ?? null, p_limite: dados.limite ?? 20 },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lida = LISTA_LGPD.safeParse(r.dados)
    if (!lida.success) return falha('erro_interno')
    const { itens, proximo_antes_de } = lida.data
    return ok({ itens, proximo_cursor: proximo_antes_de === null ? null : cursorDoId(proximo_antes_de) })
  },
})

// ── Usuários da equipe (X1; contrato v1.5, "pode cair") ────────────────────────────────────────────────────────

const POSICAO_DA_EQUIPE = z.strictObject({
  em: z
    .string()
    .max(40)
    .refine((em) => Number.isFinite(Date.parse(em))),
  id: z.uuid(),
})
type PosicaoDaEquipe = z.infer<typeof POSICAO_DA_EQUIPE>

/** Cursor opaco do X1: a posição `{em, id}` do último item da página, em base64url. Adulterado → `entrada_invalida`. */
export function cursorDaEquipe(posicao: PosicaoDaEquipe): string {
  return Buffer.from(JSON.stringify({ em: posicao.em, id: posicao.id })).toString('base64url')
}

function posicaoDoCursor(cursor: string): PosicaoDaEquipe | null {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(cursor)) return null
  try {
    const lido = POSICAO_DA_EQUIPE.safeParse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
    return lido.success ? lido.data : null
  } catch {
    return null
  }
}

export const entradaUsuarios = z.strictObject({
  cursor: z
    .string()
    .transform(posicaoDoCursor)
    .refine((posicao) => posicao !== null)
    .optional(),
  limite: z.number().int().min(1).max(200).optional(),
})

const USUARIOS_DO_BANCO = z.object({
  itens: z.array(
    z.object({
      usuario_id: z.uuid(),
      nome: z.string().nullable(),
      email: z.string(),
      papel: z.enum(PAPEIS),
      situacao: z.enum(['convidado', 'ativo', 'revogado']),
      mfa_ativo: z.boolean(),
      ultimo_acesso_em: z.string().nullable(),
    }),
  ),
  proximo: POSICAO_DA_EQUIPE.nullable(),
})

/** `admin usuarios` (X1): só gestão; `staff_list` (frente B) por keyset `(criado_em, id)`, até 200 por página. */
export const usuarios = servico({
  nome: 'admin.usuarios',
  entrada: entradaUsuarios,
  saida: saidaUsuarios,
  papeis: ['gestao'],
  registrarAcesso: 'admin.usuarios',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      'staff_list',
      { p_antes_em: dados.cursor?.em ?? null, p_antes_id: dados.cursor?.id ?? null, p_limite: dados.limite ?? 20 },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lido = USUARIOS_DO_BANCO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { itens, proximo } = lido.data
    return ok({
      itens: itens.map(({ papel, nome, ...resto }) => ({ ...resto, nome: nome ?? '', papeis: [papel] })),
      proximo_cursor: proximo === null ? null : cursorDaEquipe(proximo),
    })
  },
})
