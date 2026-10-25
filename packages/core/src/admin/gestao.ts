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
  PAPEIS,
  saidaConvidar,
  saidaEu,
  saidaLgpdListar,
  saidaPapel,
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
    const { nome, papel, papel_valido, mfa, sessao, telas } = lido.data
    return ok({
      nome: nome ?? '',
      papeis: [papel],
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
    const expira = z.object({ expira_em: z.string() }).safeParse(gravado.dados)
    return ok({
      convidado: true as const,
      expira_em: expira.success ? expira.data.expira_em : emIso(Date.now() + 24 * 3600_000),
    })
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
