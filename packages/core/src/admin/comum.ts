import { z } from 'zod'
import type { ErroDoAuth } from '../conta/regras.ts'
import { detalheDoAuth } from '../conta/regras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { PAPEIS } from './esquemas.ts'

/** Peças comuns dos serviços da equipe (S-02): a linha de `admin_roles`, os fatores do Auth e os erros do MFA. */

const LINHA = z.object({
  papel: z.enum(PAPEIS),
  nome: z.string().nullable(),
  ativado_em: z.string().nullable(),
  revogado_em: z.string().nullable(),
  convite_expira_em: z.string().nullable(),
})
export type LinhaDaEquipe = z.infer<typeof LINHA>

/**
 * A própria linha de `admin_roles`, lida **com a RLS** pelo token da chamada (a política deixa cada pessoa ler a sua;
 * o GRANT de coluna não inclui `cpf_hash` nem `origem`). `null` = não é da equipe.
 */
export async function linhaDaEquipe(
  ajuda: AjudaComSessao,
  usuario: string = ajuda.sessao.user_id,
): Promise<Resultado<LinhaDaEquipe | null, CodigoErro>> {
  const { data, error } = await ajuda
    .dbUsuario()
    .from('admin_roles')
    .select('papel, nome, ativado_em, revogado_em, convite_expira_em')
    .eq('user_id', usuario)
    .maybeSingle()
  if (error !== null) {
    ajuda.registrar(`admin_roles: ${typeof error.code === 'string' ? error.code : '?'}`)
    return falha('erro_interno')
  }
  if (data === null) return ok(null)
  const lida = LINHA.safeParse(data)
  return lida.success ? ok(lida.data) : falha('erro_interno')
}

/**
 * Pode entrar no painel (1º passo, `admin mfa`): papel não revogado e, antes da 1ª ativação, convite dentro das 24 h.
 * O papel só vale de verdade com `aal2` + TOTP, conferido no banco a cada função (`private.papel`).
 */
export function podeEntrar(linha: LinhaDaEquipe | null, agora: number = Date.now()): linha is LinhaDaEquipe {
  if (linha?.revogado_em !== null) return false
  if (linha.ativado_em !== null) return true
  const expira = Date.parse(linha.convite_expira_em ?? '')
  return Number.isFinite(expira) && expira > agora
}

const FATORES = z.object({
  factors: z.array(z.object({ id: z.string(), factor_type: z.string(), status: z.string() })),
})

export interface FatoresTotp {
  readonly verificados: readonly string[]
  readonly pendentes: readonly string[]
}

/** Fatores TOTP da conta pela API de administração do Auth (verificados e cadastros não confirmados). */
export async function fatoresTotp(ajuda: AjudaComSessao): Promise<Resultado<FatoresTotp, CodigoErro>> {
  const { data, error } = await ajuda.auth().admin.mfa.listFactors({ userId: ajuda.sessao.user_id })
  if (error !== null) {
    ajuda.registrar(detalheDoAuth('listFactors', error))
    return falha(tipoDoErroDoMfa(error) === 'pausado' ? 'servico_pausado' : 'erro_interno')
  }
  const lidos = FATORES.safeParse(data)
  if (!lidos.success) return falha('erro_interno')
  const totp = lidos.data.factors.filter((f) => f.factor_type === 'totp')
  return ok({
    verificados: totp.filter((f) => f.status === 'verified').map((f) => f.id),
    pendentes: totp.filter((f) => f.status !== 'verified').map((f) => f.id),
  })
}

/** Remove um fator pela API de administração (cadastro não confirmado, ou confirmação que o banco recusou). */
export async function removerFator(ajuda: AjudaComSessao, fatorId: string): Promise<void> {
  const { error } = await ajuda.auth().admin.mfa.deleteFactor({ userId: ajuda.sessao.user_id, id: fatorId })
  if (error !== null) ajuda.registrar(detalheDoAuth('deleteFactor', error))
}

export type TipoDeErroDoMfa = 'codigo' | 'fator' | 'sessao' | 'limite' | 'pausado' | 'outro'

/** Só status e código do Auth (a mensagem pode ecoar o que foi enviado). Códigos conferidos no dev em 25/10. */
export function tipoDoErroDoMfa(erro: ErroDoAuth): TipoDeErroDoMfa {
  const codigo = erro.code ?? ''
  if (erro.name === 'AuthRetryableFetchError' || (erro.status ?? 0) >= 500) return 'pausado'
  if (erro.status === 429 || codigo.startsWith('over_')) return 'limite'
  if (['mfa_verification_failed', 'mfa_challenge_expired', 'mfa_factor_not_found'].includes(codigo)) return 'codigo'
  if (['insufficient_aal', 'mfa_verified_factor_exists', 'too_many_enrolled_mfa_factors'].includes(codigo))
    return 'fator'
  if (['session_not_found', 'session_expired', 'bad_jwt', 'no_authorization'].includes(codigo)) return 'sessao'
  return 'outro'
}

/** O erro do verify do TOTP no código do contrato. */
export function erroDoVerify(ajuda: AjudaComSessao, erro: ErroDoAuth): CodigoErro {
  switch (tipoDoErroDoMfa(erro)) {
    case 'codigo':
      return 'totp_incorreto'
    case 'limite':
      return 'limite_excedido'
    case 'pausado':
      return 'servico_pausado'
    case 'sessao':
      return 'sessao_encerrada'
    default:
      ajuda.registrar(detalheDoAuth('mfa.verify', erro))
      return 'erro_interno'
  }
}

/** Encerra no Auth a sessão de um token que esta chamada recebeu (ex.: o `aal2` recém-emitido). */
export async function encerrarToken(
  ajuda: AjudaComSessao,
  token: string,
  escopo: 'local' | 'others',
): Promise<boolean> {
  const { error } = await ajuda.auth().admin.signOut(token, escopo)
  if (error === null || [401, 403, 404].includes(error.status ?? 0)) return true
  ajuda.registrar(detalheDoAuth(`signOut ${escopo}`, error))
  return false
}
