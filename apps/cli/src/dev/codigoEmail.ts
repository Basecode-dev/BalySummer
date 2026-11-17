import type { EnvApi } from '@baly/core/config'
import { conta } from '@baly/core/conta'
import type { SessaoDoAuth } from '@baly/core/conta'
import { criarClienteAdmin, criarDbAdmin } from '@baly/core/db'
import { falha, ok } from '@baly/core/nucleo'
import type { CodigoErro, Contexto, Dependencias, Resultado } from '@baly/core/nucleo'
import { ErroDeUso } from '../saida.ts'
import { exigirAmbienteDeDesenvolvimento } from './ambiente.ts'

/** O que o atalho usa do Auth de administração (injetável nos testes). */
export interface AuthDeAdministracao {
  generateLink(params: { type: 'signup'; email: string; password: string }): Promise<{
    data: { properties: { hashed_token: string; verification_type: string } | null } | null
    error: { status?: number | undefined; code?: string | undefined } | null
  }>
}

export interface OpcoesDoAtalho {
  /** Só para testes: o Auth de administração e a consulta do pendente. */
  readonly admin?: AuthDeAdministracao
  readonly haPendente?: (emailHash: string) => Promise<boolean>
}

function erroDoAuth(acao: string, erro: { status?: number | undefined; code?: string | undefined }): ErroDeUso {
  // Só status e código: a mensagem do Auth pode ecoar o que foi enviado.
  return new ErroDeUso(
    `${acao} recusado no projeto de desenvolvimento (HTTP ${String(erro.status ?? '?')}, ${erro.code ?? 'sem código'}).`,
  )
}

/**
 * `conta confirmar --codigo-dev` (P-030): confirma o cadastro pendente "por dentro", sem e-mail. Gera o link pela API
 * de administração (`generateLink`, que não envia nada), verifica pelo hash do token e conclui o cadastro pelo
 * serviço `conta.concluirCadastro` (o mesmo caminho do `conta confirmar`: pendente → perfil → registro de acesso).
 * O código e o hash nunca saem desta função; o que volta é o resultado do serviço.
 *
 * O link é do tipo `signup`, o mesmo do código de 10 dígitos da produção (`verifyOtp` com `type: 'signup'`), com a
 * senha do cadastro. Até 13/11 o atalho usava `magiclink`; depois disso o Auth do Supabase passou a apagar a senha da
 * conta pendente confirmada por `magiclink` (proteção contra o cadastro antecipado por outra pessoa), e a persona
 * ficava sem conseguir entrar nem confirmar a senha de novo (17/11, roteiro 3). Só confirma quem tem cadastro pendente.
 */
export async function confirmarCadastroPeloDev(
  env: EnvApi,
  deps: Dependencias,
  entrada: { readonly email: string; readonly senha: string; readonly ctx: Contexto },
  opcoes: OpcoesDoAtalho = {},
): Promise<Resultado<{ primeiro_nome: string; sessao: SessaoDoAuth }, CodigoErro>> {
  exigirAmbienteDeDesenvolvimento(env)
  const email = entrada.email.trim().toLowerCase()
  if (!email.endsWith('@teste.local')) throw new ErroDeUso('O atalho do código só confirma contas @teste.local.')
  if (deps.sinais === undefined) throw new ErroDeUso('Sem SIGNALS_HMAC_KEY o atalho não acha o cadastro pendente.')

  const emailHash = deps.sinais().hash('email', email)
  const haPendente =
    opcoes.haPendente ??
    (async (hash: string) => {
      const r = await criarDbAdmin(env).rpc('signup_pending_status', { p_email_hash: hash })
      const dados: unknown = r.data
      return (
        r.error === null &&
        typeof dados === 'object' &&
        dados !== null &&
        'pendente' in dados &&
        dados.pendente === true
      )
    })
  if (!(await haPendente(emailHash))) return falha('cadastro_expirado')

  const admin: AuthDeAdministracao = opcoes.admin ?? criarClienteAdmin(env).auth.admin
  const link = await admin.generateLink({ type: 'signup', email, password: entrada.senha })
  if (link.error !== null) throw erroDoAuth('generateLink', link.error)
  const propriedades = link.data?.properties
  if (propriedades === undefined || propriedades === null) throw new ErroDeUso('generateLink não devolveu o link.')

  const verificado = await deps.auth(entrada.ctx.ip).verifyOtp({
    token_hash: propriedades.hashed_token,
    type: propriedades.verification_type,
  })
  if (verificado.error !== null) throw erroDoAuth('verifyOtp', verificado.error)
  const nova = verificado.data.session
  if (nova === null) throw new ErroDeUso('verifyOtp não devolveu a sessão.')

  const concluido = await conta.concluirCadastro(deps, { entrada: {}, token: nova.access_token, ctx: entrada.ctx })
  if (!concluido.ok) return concluido
  return ok({
    primeiro_nome: concluido.dados.primeiro_nome,
    sessao: {
      access_token: nova.access_token,
      refresh_token: nova.refresh_token,
      expira_em: nova.expires_at ?? Math.floor(Date.now() / 1000) + nova.expires_in,
    },
  })
}
