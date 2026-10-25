import type { EnvApi } from '@baly/core/config'
import { criarClienteAdmin } from '@baly/core/db'
import { ErroDeUso } from '../saida.ts'
import { exigirAmbienteDeDesenvolvimento } from './ambiente.ts'

/** O que a limpeza usa do Auth de administração (injetável nos testes). */
export interface AdminDeContas {
  getUserById(id: string): Promise<{
    data: { user: { email?: string | undefined } | null }
    error: { status?: number | undefined; code?: string | undefined } | null
  }>
  deleteUser(id: string): Promise<{ error: { status?: number | undefined; code?: string | undefined } | null }>
}

/**
 * Apaga **uma** conta de teste que a própria CLI criou (a da sessão), no projeto de desenvolvimento. Confere de novo,
 * no Auth, que o e-mail da conta é o da sessão e é `@teste.local`; se não for, não apaga nada. O perfil e o que
 * depende dele saem em cascata.
 */
export async function apagarContaDeTeste(
  env: Pick<EnvApi, 'modo' | 'ref' | 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>,
  conta: { readonly user_id: string; readonly email: string },
  admin: AdminDeContas = criarClienteAdmin(env).auth.admin,
): Promise<'apagada' | 'nao_encontrada'> {
  exigirAmbienteDeDesenvolvimento(env)
  const email = conta.email.trim().toLowerCase()
  if (!email.endsWith('@teste.local')) throw new ErroDeUso('Só contas @teste.local são apagadas pela CLI.')

  const atual = await admin.getUserById(conta.user_id)
  if (atual.error?.status === 404 || (atual.error === null && atual.data.user === null)) return 'nao_encontrada'
  if (atual.error !== null) {
    throw new ErroDeUso(`Não foi possível ler a conta de teste (HTTP ${String(atual.error.status ?? '?')}).`)
  }
  if (atual.data.user?.email?.toLowerCase() !== email) {
    throw new ErroDeUso('O e-mail da conta não confere com o da sessão: nada foi apagado.')
  }
  const apagada = await admin.deleteUser(conta.user_id)
  if (apagada.error !== null) {
    throw new ErroDeUso(`Não foi possível apagar a conta de teste (HTTP ${String(apagada.error.status ?? '?')}).`)
  }
  return 'apagada'
}
