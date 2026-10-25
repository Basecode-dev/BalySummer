/**
 * Atalhos de desenvolvimento da **equipe de teste** (S-02): código do convite sem e-mail, cofre do segredo TOTP e o
 * código do autenticador gerado aqui. Só no `BalySummer` (ou na pilha local) e só para contas com
 * `admin_roles.origem = 'teste'`; fora disso, `ambiente_nao_permitido` (código só desta CLI, §4.4). A equipe real
 * existe só na produção (D37) e cadastra o TOTP lendo o QR na tela, com o próprio celular.
 */
import type { EnvApi, FonteDeEnv } from '@baly/core/config'
import { criarClienteAdmin } from '@baly/core/db'
import type { Dependencias } from '@baly/core/nucleo'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import { ErroDeUso } from '../saida.ts'
import { ErroAmbienteNaoPermitido, exigirAmbienteDeDesenvolvimento } from './ambiente.ts'
import {
  codigoTotpDoSegredo,
  esperaAteOProximoPasso,
  gravarSegredoTotp,
  lerSegredoTotp,
  medirDesvioDoRelogio,
} from './totp.ts'

/** Leituras que só o dono do banco faz (a API não expõe `origem` nem `auth.users`): injetáveis nos testes. */
export interface ConsultaDaEquipe {
  /** `admin_roles.origem` da conta, ou `null` se ela não é da equipe. */
  origemDaEquipe(userId: string): Promise<string | null>
  /** Há convite pendente (usuário convidado, sem confirmar, com papel não ativado nem revogado) para o e-mail? */
  convitePendente(email: string): Promise<boolean>
}

/** Pela conexão da CLI com o banco (a mesma dos ataques e do `banco testar`), uma consulta por chamada. */
export function consultaPeloBanco(raiz: string, fonte: FonteDeEnv): ConsultaDaEquipe {
  async function comBanco<T>(consulta: (sql: Awaited<ReturnType<typeof conectarPeloAmbiente>>) => Promise<T>) {
    const sql = await conectarPeloAmbiente(raiz, fonte)
    try {
      return await consulta(sql)
    } finally {
      await sql.end({ timeout: 5 })
    }
  }
  return {
    origemDaEquipe: (userId) =>
      comBanco(async (sql) => {
        const [linha] = await sql<{ origem: string }[]>`
          select origem from public.admin_roles where user_id = ${userId}`
        return linha?.origem ?? null
      }),
    convitePendente: (email) =>
      comBanco(async (sql) => {
        const linhas = await sql<{ ok: number }[]>`
          select 1 as ok
            from auth.users u
            join public.admin_roles r on r.user_id = u.id
           where lower(u.email) = ${email.toLowerCase()}
             and u.invited_at is not null and u.email_confirmed_at is null
             and r.ativado_em is null and r.revogado_em is null
           limit 1`
        return linhas.length > 0
      }),
  }
}

/** S02-08: atalhos de TOTP só para conta de teste da equipe, no projeto de desenvolvimento. */
export async function exigirContaDeTesteDaEquipe(
  env: Pick<EnvApi, 'modo' | 'ref'>,
  userId: string,
  consulta: Pick<ConsultaDaEquipe, 'origemDaEquipe'>,
): Promise<void> {
  exigirAmbienteDeDesenvolvimento(env)
  if ((await consulta.origemDaEquipe(userId)) !== 'teste') {
    throw new ErroAmbienteNaoPermitido('a conta não é de teste da equipe (admin_roles.origem = teste).')
  }
}

/** O que o atalho do convite usa do Auth de administração (injetável nos testes). */
export interface AuthDoConvite {
  generateLink(params: { type: 'invite'; email: string }): Promise<{
    data: { properties: { email_otp?: string } | null } | null
    error: { status?: number | undefined; code?: string | undefined } | null
  }>
}

/**
 * `admin ativar --codigo-dev`: o código de 10 dígitos do convite, sem e-mail (o hook do dev descarta a mensagem). Só
 * para convite pendente `@teste.local`: em e-mail sem convite, o `generateLink` criaria um usuário. O código vai
 * direto ao serviço `equipe.ativar` (o mesmo caminho da tela) e nunca é impresso.
 */
export async function codigoDoConvitePeloDev(
  env: EnvApi,
  email: string,
  opcoes: { readonly consulta: Pick<ConsultaDaEquipe, 'convitePendente'>; readonly admin?: AuthDoConvite },
): Promise<string> {
  exigirAmbienteDeDesenvolvimento(env)
  const canonico = email.trim().toLowerCase()
  if (!canonico.endsWith('@teste.local')) throw new ErroDeUso('O atalho do convite só serve a contas @teste.local.')
  if (!(await opcoes.consulta.convitePendente(canonico))) {
    throw new ErroDeUso('Não há convite pendente para este e-mail (rode antes o admin convidar).')
  }
  const admin: AuthDoConvite = opcoes.admin ?? criarClienteAdmin(env).auth.admin
  const link = await admin.generateLink({ type: 'invite', email: canonico })
  if (link.error !== null) {
    throw new ErroDeUso(
      `generateLink recusado (HTTP ${String(link.error.status ?? '?')}, ${link.error.code ?? 'sem código'}).`,
    )
  }
  const codigo = link.data?.properties?.email_otp ?? ''
  if (!/^\d{6,10}$/.test(codigo)) throw new ErroDeUso('generateLink não devolveu o código do convite.')
  return codigo
}

/**
 * Embrulha o `mfa` das dependências: o segredo da resposta do `enroll` vai para `aoCadastrar` (o cofre) e a resposta
 * segue igual para o serviço, que devolve só o id e o QR. Nada aqui imprime.
 */
export function mfaComCofre(deps: Dependencias, aoCadastrar: (fatorId: string, segredo: string) => void): Dependencias {
  const original = deps.mfa
  if (original === undefined) return deps
  return {
    ...deps,
    mfa: (ip, token) => {
      const mfa = original(ip, token)
      return new Proxy(mfa, {
        get(alvo, chave, receptor) {
          const valor: unknown = Reflect.get(alvo, chave, receptor)
          if (chave !== 'enroll' || typeof valor !== 'function') return valor
          const enroll = mfa.enroll.bind(mfa)
          const comCofre = async (params: Parameters<typeof enroll>[0]) => {
            const r = await enroll(params)
            if (r.error === null && r.data.type === 'totp') aoCadastrar(r.data.id, r.data.totp.secret)
            return r
          }
          // O `enroll` do supabase-js é sobrecarregado (totp, phone, webauthn); o embrulho repassa qualquer um.
          return comCofre as typeof mfa.enroll
        },
      })
    },
  }
}

/** `admin mfa iniciar` na CLI: confere a conta de teste e liga o cofre da persona às dependências. */
export async function dependenciasComCofreDaPersona(
  env: EnvApi,
  deps: Dependencias,
  persona: { readonly pasta: string; readonly rotulo: string; readonly userId: string },
  consulta: Pick<ConsultaDaEquipe, 'origemDaEquipe'>,
): Promise<Dependencias> {
  await exigirContaDeTesteDaEquipe(env, persona.userId, consulta)
  return mfaComCofre(deps, (fatorId, segredo) => {
    gravarSegredoTotp(persona.pasta, persona.rotulo, { user_id: persona.userId, fator_id: fatorId, segredo })
  })
}

/**
 * O código do autenticador da persona de teste, na hora do servidor (compensa o relógio desta máquina). Perto da
 * virada do passo, espera o próximo. Sem segredo no cofre → erro de uso (cadastre o TOTP pela CLI antes).
 */
export async function codigoTotpDaPersona(
  env: EnvApi,
  persona: { readonly pasta: string; readonly rotulo: string; readonly userId: string },
  consulta: Pick<ConsultaDaEquipe, 'origemDaEquipe'>,
  buscar: typeof fetch = fetch,
): Promise<{ codigo: string; fator_id: string }> {
  await exigirContaDeTesteDaEquipe(env, persona.userId, consulta)
  const guardado = lerSegredoTotp(persona.pasta, persona.rotulo, persona.userId)
  if (guardado === null) {
    throw new ErroDeUso('Esta persona não tem TOTP no cofre da CLI: rode admin mfa iniciar e admin mfa confirmar.')
  }
  const desvio = await medirDesvioDoRelogio(env, buscar)
  const espera = esperaAteOProximoPasso(Date.now() + desvio)
  if (espera > 0) {
    await new Promise((resolver) => {
      setTimeout(resolver, espera + 100)
    })
  }
  return { codigo: codigoTotpDoSegredo(guardado.segredo, Date.now() + desvio), fator_id: guardado.fator_id }
}
