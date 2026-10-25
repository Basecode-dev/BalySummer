/**
 * Limpeza dos roteiros: apaga a conta que a persona da execução criou pela CLI, e só ela.
 *
 * A conta nasce pelo serviço (`conta criar` → `signUp`), sem a marca de teste em `app_metadata` que as personas da
 * matriz recebem. Por isso a conferência é outra: o e-mail é o da persona (domínio de teste e o id da execução, que é
 * aleatório), a conta é achada pelo e-mail exato e foi criada depois do início do roteiro. O id vem do banco (leitura
 * numa transação somente leitura) porque, se a confirmação falhar, a conta fica sem sessão; a exclusão vai pela API de
 * administração do Auth, que leva junto o perfil, o pendente e o resto em cascata.
 */
import type { FonteDeEnv } from '@baly/core/config'
import { criarClienteAdmin } from '@baly/core/db'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import type { Sql } from '../banco/executor.ts'
import { DOMINIO_DE_TESTE } from '../ataques/personas.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { registrosPeloBanco } from '../dev/contaDeTeste.ts'
import { ErroDeUso } from '../saida.ts'
import type { Verificacao } from './passos.ts'

export interface ContaEncontrada {
  readonly id: string
  readonly email: string
  readonly criadaEm: Date
}

/** O que a limpeza precisa do Auth e do banco. Injetável nos testes; a real é `fonteDeContasDoAlvo`. */
export interface FonteDeContas {
  buscarPorEmail(email: string): Promise<ContaEncontrada | null>
  /** P-076: cupom, itens, foto, livro-razão ou resgate prendem a conta no dev (o `deleteUser` daria HTTP 500). */
  temCupomOuFoto(id: string): Promise<boolean>
  apagar(id: string): Promise<void>
  existe(id: string): Promise<boolean>
}

/** Folga para o relógio desta máquina atrasado em relação ao do servidor (P-010). */
const FOLGA_DO_RELOGIO_MS = 10 * 60_000

const inicioDoId = (id: string) => `${id.slice(0, 8)}…`

export async function apagarContaDoRoteiro(
  fonte: FonteDeContas,
  email: string,
  execucao: string,
  inicio: Date,
): Promise<Verificacao> {
  if (!email.endsWith(DOMINIO_DE_TESTE) || !email.includes(`-${execucao}-`)) {
    return { ok: false, evidencia: 'não apagada: o e-mail não é da persona desta execução' }
  }
  let id = ''
  try {
    const conta = await fonte.buscarPorEmail(email)
    if (conta === null) {
      return { ok: true, evidencia: 'nenhuma conta com o e-mail da persona: o cadastro não chegou ao Auth' }
    }
    id = conta.id
    if (conta.email !== email || conta.criadaEm.getTime() < inicio.getTime() - FOLGA_DO_RELOGIO_MS) {
      return { ok: false, evidencia: `não apagada: a conta ${inicioDoId(id)} é anterior a este roteiro` }
    }
    // Decisão do responsável (P-076): conta de teste com cupom ou foto fica no dev, marcada como teste. Não é erro.
    if (await fonte.temCupomOuFoto(id)) {
      return { ok: true, evidencia: `conta da persona mantida no dev (${inicioDoId(id)}): tem cupom ou foto (P-076)` }
    }
    await fonte.apagar(id)
    if (await fonte.existe(id)) return { ok: false, evidencia: `não apagada: ${inicioDoId(id)} ainda existe no Auth` }
    return { ok: true, evidencia: `conta da persona apagada (${inicioDoId(id)})` }
  } catch (erro) {
    const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
    return { ok: false, evidencia: `não apagada: ${id === '' ? 'conta não lida' : inicioDoId(id)} (${motivo})` }
  }
}

interface ErroDoAuth {
  readonly status?: number | undefined
  readonly code?: string | undefined
}

const erroDoAuth = (acao: string, erro: ErroDoAuth) =>
  new ErroDeUso(`${acao}: HTTP ${String(erro.status ?? '?')}, ${erro.code ?? 'sem código'}`)

/**
 * Contas do alvo: id pelo banco (somente leitura), o que prende a conta pelo `registrosPeloBanco` da frente A (o
 * mesmo do `conta apagar-teste`), exclusão e conferência pela API de administração do Auth.
 */
export function fonteDeContasDoAlvo(raiz: string, env: FonteDeEnv, alvo: AlvoDaApi): FonteDeContas {
  const admin = criarClienteAdmin({ SUPABASE_URL: alvo.url, SUPABASE_SECRET_KEY: alvo.chaveSecreta })
  const registros = registrosPeloBanco(raiz, env)
  return {
    temCupomOuFoto: (id) => registros.temCupomOuFoto(id),

    async buscarPorEmail(email) {
      const sql: Sql = await conectarPeloAmbiente(raiz, env)
      try {
        const linhas = await sql.begin(
          'read only',
          (tx) =>
            tx<{ id: string; email: string; criada_em: Date }[]>`
            select id::text as id, email, created_at as criada_em from auth.users where email = ${email} limit 2`,
        )
        if (linhas.length > 1) throw new ErroDeUso('mais de uma conta com o e-mail da persona')
        const [linha] = linhas
        return linha === undefined ? null : { id: linha.id, email: linha.email, criadaEm: linha.criada_em }
      } finally {
        await sql.end({ timeout: 5 })
      }
    },

    async apagar(id) {
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error !== null) throw erroDoAuth('o Auth recusou a exclusão', error)
    },

    async existe(id) {
      const { error } = await admin.auth.admin.getUserById(id)
      if (error === null) return true
      if (error.status === 404) return false
      throw erroDoAuth('o Auth não respondeu à conferência', error)
    },
  }
}
