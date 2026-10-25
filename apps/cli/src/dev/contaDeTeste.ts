import type { EnvApi, FonteDeEnv } from '@baly/core/config'
import { criarClienteAdmin } from '@baly/core/db'
import { conectarPeloAmbiente } from '../banco/executor.ts'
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
 * P-076 (decisão do responsável): não há exceção nos gatilhos e chaves que guardam cupom, foto, itens, livro-razão e
 * resgate. A conta de teste que tem algum deles **fica no dev** (já nasce com `profiles.origem = 'teste'`); só a que
 * não tem é apagada. Sem esta conferência, o `deleteUser` do Auth falha com HTTP 500 (a cascada esbarra nas chaves).
 */
export interface RegistrosQueFicam {
  temCupomOuFoto(userId: string): Promise<boolean>
}

/** Pela conexão da CLI com o banco (dono do banco, leitura): cupom, itens, foto, livro-razão ou resgate da conta. */
export function registrosPeloBanco(raiz: string, fonte: FonteDeEnv): RegistrosQueFicam {
  return {
    async temCupomOuFoto(userId) {
      const sql = await conectarPeloAmbiente(raiz, fonte)
      try {
        const [linha] = await sql<{ fica: boolean }[]>`
          select exists (select 1 from public.receipts where user_id = ${userId})
              or exists (select 1 from public.receipt_items where user_id = ${userId})
              or exists (select 1 from private.receipt_photos where user_id = ${userId})
              or exists (select 1 from public.points_ledger where user_id = ${userId})
              or exists (select 1 from public.redemptions where user_id = ${userId}) as fica`
        return linha?.fica === true
      } finally {
        await sql.end({ timeout: 5 })
      }
    },
  }
}

/**
 * Apaga **uma** conta de teste que a própria CLI criou (a da sessão), no projeto de desenvolvimento. Confere de novo,
 * no Auth, que o e-mail da conta é o da sessão e é `@teste.local`; se não for, não apaga nada. O perfil e o que
 * depende dele saem em cascata. Conta com cupom ou foto → `mantida` (P-076), sem chamar o `deleteUser`.
 */
export async function apagarContaDeTeste(
  env: Pick<EnvApi, 'modo' | 'ref' | 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY'>,
  conta: { readonly user_id: string; readonly email: string },
  registros: RegistrosQueFicam,
  admin: AdminDeContas = criarClienteAdmin(env).auth.admin,
): Promise<'apagada' | 'nao_encontrada' | 'mantida'> {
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
  if (await registros.temCupomOuFoto(conta.user_id)) return 'mantida'
  const apagada = await admin.deleteUser(conta.user_id)
  if (apagada.error !== null) {
    throw new ErroDeUso(`Não foi possível apagar a conta de teste (HTTP ${String(apagada.error.status ?? '?')}).`)
  }
  return 'apagada'
}
