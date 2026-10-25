import type { RespostaSql } from '../db/dbAdmin.ts'
import { ehCodigoComum, falha, ok } from './erros.ts'
import type { CodigoErro, Resultado } from './erros.ts'
import { codigoDoErroSql, codigoDoMotivoSql } from './mapaSql.ts'
import type { SobrescritaSql } from './mapaSql.ts'
import type { Papel } from './servico.ts'
import type { SessaoVerificada } from './sessao.ts'

interface ChamadorRpc {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
}

/** Aqui a sessão já foi verificada pelo token: se o banco não a reconhece, ela foi encerrada. */
const SOBRESCRITA: SobrescritaSql = { not_authenticated: 'sessao_encerrada' }

/**
 * `conferirPapel` do `servico()` (P-025): `papel_srv(p_user_id, p_session_id, p_papeis)` da frente B embrulha o
 * `private.papel` (papel ativo e não revogado, sessão da equipe de no máximo 8 h, `aal2` e TOTP recente) e devolve
 * `{ok}` ou `{ok:false, motivo}`. Qualquer outra coisa (função ausente, erro, resposta estranha) recusa.
 */
export function criarConferidorDePapel(
  sql: ChamadorRpc,
): (sessao: SessaoVerificada, papeis: readonly Papel[]) => Promise<Resultado<null>> {
  // Só códigos comuns saem daqui (sem_permissao, sessao_encerrada, sessao_equipe_expirada, mfa_obrigatorio…).
  const recusa = (codigo: CodigoErro) => falha(ehCodigoComum(codigo) ? codigo : 'erro_interno')
  return async (sessao, papeis) => {
    if (papeis.length === 0) return falha('erro_interno')
    const r = await sql.rpc('papel_srv', {
      p_user_id: sessao.user_id,
      p_session_id: sessao.session_id,
      p_papeis: [...papeis],
    })
    if (r.error !== null) return recusa(codigoDoErroSql(r.error, SOBRESCRITA))
    const dados: unknown = r.data
    if (typeof dados !== 'object' || dados === null || !('ok' in dados)) return falha('erro_interno')
    if (dados.ok === true) return ok(null)
    const motivo = 'motivo' in dados && typeof dados.motivo === 'string' ? dados.motivo : ''
    return recusa(codigoDoMotivoSql(motivo, SOBRESCRITA))
  }
}
