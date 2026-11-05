/**
 * Primeiro administrador da produção (P-185). A produção nasce sem equipe, e o convite normal (`admin convidar`) exige
 * uma gestão, que só existe depois. O primeiro de cada cargo entra por aqui, pelo workflow
 * `producao-primeiro-admin.yml` (environment `producao`, com aprovação do responsável): o auditor com `admin_roles.adm`
 * (administrador, que só se liga no banco, S-09), a primeira gestão e a primeira logística (até a tela de usuários e
 * convites existir, P-197, ninguém mais convida na produção: a CLI nunca roda contra ela, D37). Cargo já ocupado recusa.
 *
 * Passos: confere no banco que o lugar está vago (nenhum vigente: conta ativada ou convite de outra pessoa no prazo)
 * → convite pelo Auth (o e-mail de convite em português leva o código) → grava o papel numa transação que trava
 * `admin_roles` e confere tudo de novo, com convite de 24 h e alerta à gestão → a pessoa aceita em `/admin/convite`
 * (`admin ativar`) e cadastra o autenticador (`staff_activate`), como qualquer convidado.
 *
 * Exceção declarada à D34: grava em `admin_roles` direto como dono do banco (não há sessão de equipe a conferir, e o
 * `adm` só muda no banco). Só roda no CI de produção (`alvo.ts`); o `criado_por` fica nulo e o alerta tem como ator a
 * própria pessoa convidada (não existe outra conta da equipe).
 */
import { readFile } from 'node:fs/promises'
import type postgres from 'postgres'
import { criarClienteAdmin } from '@baly/core/db'
import type { Sql } from '../banco/executor.ts'
import { ErroDeUso } from '../saida.ts'
import type { AlvoDaProducao } from './alvo.ts'

/** Cargos que o primeiro convite cobre. Os demais (outros auditores, leitura) vêm pela gestão. */
export const PAPEIS_INICIAIS = ['auditor', 'gestao', 'logistica'] as const
export type PapelInicial = (typeof PAPEIS_INICIAIS)[number]

export interface PedidoDoPrimeiroAdmin {
  readonly email: string
  readonly nome: string
  /** `auditor` entra como administrador (`adm = true`); `gestao` e `logistica`, o primeiro de cada um. */
  readonly papel: PapelInicial
}

function ehPapelInicial(valor: unknown): valor is PapelInicial {
  return PAPEIS_INICIAIS.some((papel) => papel === valor)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const NOME = /^\p{L}[\p{L}'’. -]*$/u

function ehObjeto(valor: unknown): valor is Readonly<Record<string, unknown>> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

/** Valida e normaliza o pedido. As mensagens nunca repetem o valor recebido. */
export function lerPedido(valores: Readonly<Record<string, unknown>>): PedidoDoPrimeiroAdmin {
  const email = typeof valores.email === 'string' ? valores.email.trim().toLowerCase() : ''
  if (email.length > 254 || !EMAIL.test(email)) throw new ErroDeUso('E-mail inválido.')
  const nome = typeof valores.nome === 'string' ? valores.nome.trim().replace(/\s+/g, ' ') : ''
  if (nome.length < 3 || nome.length > 120 || !NOME.test(nome)) {
    throw new ErroDeUso('Nome inválido: de 3 a 120 caracteres, só letras, espaço, ponto, hífen e apóstrofo.')
  }
  const papel = valores.papel === undefined || valores.papel === '' ? 'auditor' : valores.papel
  if (!ehPapelInicial(papel)) throw new ErroDeUso('Papel só aceita auditor (administrador), gestao ou logistica.')
  return { email, nome, papel }
}

/**
 * As entradas do `workflow_dispatch`, lidas do arquivo do evento (`GITHUB_EVENT_PATH`): o e-mail e o nome não passam
 * pela linha de comando nem pelo ambiente do passo, que o GitHub mostra no registro.
 */
export async function pedidoDoEvento(caminho: string | undefined): Promise<PedidoDoPrimeiroAdmin> {
  if (caminho === undefined || caminho.trim() === '') {
    throw new ErroDeUso('GITHUB_EVENT_PATH ausente: --do-evento só funciona no GitHub Actions.')
  }
  let evento: unknown
  try {
    evento = JSON.parse(await readFile(caminho, 'utf8'))
  } catch {
    throw new ErroDeUso('Não foi possível ler o evento do workflow.')
  }
  const entradas = ehObjeto(evento) ? evento.inputs : undefined
  if (!ehObjeto(entradas)) throw new ErroDeUso('O evento do workflow não traz as entradas (inputs).')
  return lerPedido(entradas)
}

/** Lugar ocupado: conta ativada no mesmo cargo, ou convite de outra pessoa ainda no prazo de 24 h. */
export type Ocupado = 'ja_existe' | 'convite_pendente'

/** O e-mail já é de outra conta: participante, cadastro pendente, conta confirmada ou outro papel na equipe. */
export type MotivoDaRecusa = Ocupado | 'email_indisponivel' | 'usuario_invalido' | 'auth_recusou'

export type ResultadoDoPrimeiroAdmin =
  | {
      readonly ok: true
      readonly papel: PapelInicial
      readonly adm: boolean
      readonly expira_em: string
      /** Convite pendente da mesma pessoa, reenviado (o código anterior deixa de valer). */
      readonly reenvio: boolean
    }
  | { readonly ok: false; readonly motivo: MotivoDaRecusa; readonly codigo?: string }

export interface BancoDoPrimeiroAdmin {
  /** Só leitura, antes de qualquer convite: `null` = pode convidar. */
  conferir(pedido: PedidoDoPrimeiroAdmin): Promise<Ocupado | 'email_indisponivel' | null>
  /** Numa transação que trava `admin_roles`: confere de novo e grava o papel com convite de 24 h. */
  gravar(
    pedido: PedidoDoPrimeiroAdmin,
    usuarioId: string,
  ): Promise<
    | { readonly ok: true; readonly expira_em: string; readonly reenvio: boolean }
    | { readonly ok: false; readonly motivo: Ocupado | 'email_indisponivel' | 'usuario_invalido' }
  >
}

export interface AuthDoPrimeiroAdmin {
  convidar(
    email: string,
  ): Promise<
    | { readonly ok: true; readonly usuario_id: string; readonly novo: boolean }
    | { readonly ok: false; readonly motivo: 'email_indisponivel' | 'auth_recusou'; readonly codigo?: string }
  >
  /** Apaga a conta que o convite acabou de criar quando o banco recusa (como o `admin convidar`). */
  apagar(usuarioId: string): Promise<void>
}

export async function criarPrimeiroAdmin(
  pedido: PedidoDoPrimeiroAdmin,
  deps: { readonly banco: BancoDoPrimeiroAdmin; readonly auth: AuthDoPrimeiroAdmin },
): Promise<ResultadoDoPrimeiroAdmin> {
  const antes = await deps.banco.conferir(pedido)
  if (antes !== null) return { ok: false, motivo: antes }

  const convite = await deps.auth.convidar(pedido.email)
  if (!convite.ok) return convite

  const gravado = await deps.banco.gravar(pedido, convite.usuario_id)
  if (!gravado.ok) {
    if (convite.novo) await deps.auth.apagar(convite.usuario_id)
    return { ok: false, motivo: gravado.motivo }
  }
  return {
    ok: true,
    papel: pedido.papel,
    adm: pedido.papel === 'auditor',
    expira_em: gravado.expira_em,
    reenvio: gravado.reenvio,
  }
}

// ── Banco da produção (como dono, pelo pooler com TLS conferido) ──────────────────────────────────────────────────

type Consulta = postgres.TransactionSql

/**
 * O lugar do pedido e o e-mail. Vigente no cargo: linha não revogada com `adm` (administrador; qualquer papel, para
 * ninguém virar um segundo administrador por aqui) ou com o papel pedido (`gestao`, `logistica`). Convite pendente da
 * mesma pessoa no mesmo cargo é reenvio; qualquer outra ligação do e-mail com uma conta recusa.
 */
async function situacao(
  consulta: Consulta,
  pedido: PedidoDoPrimeiroAdmin,
): Promise<Ocupado | 'email_indisponivel' | null> {
  const adm = pedido.papel === 'auditor'
  const [linha] = await consulta<{ ativo: boolean; de_outra: boolean; indisponivel: boolean }[]>`
    with cargo as (
      select r.ativado_em, r.convite_expira_em, u.email
        from public.admin_roles r
        join auth.users u on u.id = r.user_id
       where r.revogado_em is null
         and case when ${adm}::boolean then r.adm else r.papel = ${pedido.papel} end
    )
    select exists (select 1 from cargo where ativado_em is not null) as ativo,
           exists (select 1 from cargo
                    where ativado_em is null and convite_expira_em > now() and lower(email) <> ${pedido.email}) as de_outra,
           exists (select 1 from auth.users u
                    where lower(u.email) = ${pedido.email}
                      and (u.email_confirmed_at is not null
                           or u.invited_at is null
                           or exists (select 1 from public.profiles p where p.id = u.id)
                           or exists (select 1 from private.cadastros_pendentes c where c.user_id = u.id)
                           or exists (select 1 from public.admin_roles r
                                       where r.user_id = u.id
                                         and not (r.ativado_em is null and r.revogado_em is null
                                                  and r.papel = ${pedido.papel} and r.adm = ${adm}::boolean)))
                  ) as indisponivel`
  if (linha === undefined) throw new Error('consulta_sem_linha')
  if (linha.ativo) return 'ja_existe'
  if (linha.de_outra) return 'convite_pendente'
  return linha.indisponivel ? 'email_indisponivel' : null
}

export function bancoDaProducao(sql: Sql): BancoDoPrimeiroAdmin {
  return {
    conferir: (pedido) => sql.begin('read only', (tx) => situacao(tx, pedido)),
    gravar: (pedido, usuarioId) =>
      sql.begin(async (consulta) => {
        const adm = pedido.papel === 'auditor'
        await consulta`set local lock_timeout = '5s'`
        // Dois disparos ao mesmo tempo: o segundo espera o primeiro e encontra o lugar ocupado.
        await consulta`lock table public.admin_roles in share row exclusive mode`
        const ocupado = await situacao(consulta, pedido)
        if (ocupado !== null) return { ok: false as const, motivo: ocupado }

        // A conta é a que o Auth acabou de convidar (ou reenviar) para este e-mail, ainda não confirmada.
        const [conta] = await consulta<{ recente: boolean }[]>`
          select u.invited_at > now() - interval '1 hour' and u.email_confirmed_at is null as recente
            from auth.users u
           where u.id = ${usuarioId}::uuid and lower(u.email) = ${pedido.email}`
        if (conta?.recente !== true) return { ok: false as const, motivo: 'usuario_invalido' as const }

        const [existente] = await consulta<{ user_id: string }[]>`
          select r.user_id::text from public.admin_roles r where r.user_id = ${usuarioId}::uuid`
        const [gravado] =
          existente === undefined
            ? await consulta<{ expira_em: Date }[]>`
                insert into public.admin_roles (user_id, papel, adm, nome, origem, convite_expira_em)
                values (${usuarioId}::uuid, ${pedido.papel}, ${adm}::boolean, ${pedido.nome}, 'app',
                        now() + interval '24 hours')
                returning convite_expira_em as expira_em`
            : await consulta<{ expira_em: Date }[]>`
                update public.admin_roles r
                   set nome = ${pedido.nome}, convite_expira_em = now() + interval '24 hours'
                 where r.user_id = ${usuarioId}::uuid and r.ativado_em is null and r.revogado_em is null
                   and r.papel = ${pedido.papel} and r.adm = ${adm}::boolean
                returning r.convite_expira_em as expira_em`
        if (gravado === undefined) return { ok: false as const, motivo: 'email_indisponivel' as const }

        // Mesmo registro do `staff_invite` (ação `convite_criado`, só `papel` e `reconvite`, sem dado pessoal).
        await consulta`
          select private.alertar_gestao(${usuarioId}::uuid, 'convite_criado', 'admin_roles', ${usuarioId}::text,
                                        jsonb_build_object('papel', ${pedido.papel}::text,
                                                           'reconvite', ${existente === undefined ? null : 'convite'}::text))`
        return { ok: true as const, expira_em: gravado.expira_em.toISOString(), reenvio: existente !== undefined }
      }),
  }
}

// ── Auth da produção (chave secreta do environment `producao`) ──────────────────────────────────────────────────

export function authDaProducao(alvo: AlvoDaProducao, chaveSecreta: string): AuthDoPrimeiroAdmin {
  const admin = criarClienteAdmin({
    SUPABASE_URL: `https://${alvo.ref}.supabase.co`,
    SUPABASE_SECRET_KEY: chaveSecreta,
  }).auth.admin
  return {
    async convidar(email) {
      const { data, error } = await admin.inviteUserByEmail(email)
      if (error !== null) {
        if (error.code === 'email_exists' || error.code === 'user_already_exists') {
          return { ok: false, motivo: 'email_indisponivel' }
        }
        // Só o código do Auth (ex.: over_email_send_rate_limit), nunca a mensagem, que pode repetir o e-mail.
        return { ok: false, motivo: 'auth_recusou', codigo: error.code ?? `http_${String(error.status ?? '?')}` }
      }
      const criadoEm = Date.parse(data.user.created_at)
      const novo =
        Number.isFinite(criadoEm) && Date.now() - criadoEm < 60_000 && data.user.email_confirmed_at === undefined
      return { ok: true, usuario_id: data.user.id, novo }
    },
    async apagar(usuarioId) {
      await admin.deleteUser(usuarioId)
    },
  }
}
