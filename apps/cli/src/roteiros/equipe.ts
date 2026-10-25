/**
 * O auditor de teste dos roteiros 2 e 4 (S-02, S-06): nasce como as contas de teste da semana, pela API de
 * administração do Auth (já confirmado, com a marca de teste em `app_metadata`) e com o papel `auditor` em
 * `admin_roles` (`origem = 'teste'`, convite vigente, ainda sem `ativado_em`). O papel só passa a valer depois que a
 * própria CLI cadastra o TOTP (`admin mfa`, frente A): o roteiro não pula nenhuma conferência do banco.
 *
 * A limpeza apaga só a conta que a execução criou, conferindo de novo e-mail e marca; o papel sai em cascata.
 */
import type { FonteDeEnv } from '@baly/core/config'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { DOMINIO_DE_TESTE, provedorSupabase } from '../ataques/personas.ts'
import type { ProvedorDeContas } from '../ataques/personas.ts'
import { ErroDeUso } from '../saida.ts'
import type { Verificacao } from './passos.ts'

export interface FonteDeEquipe {
  /** Cria a conta e o papel (ainda sem TOTP). Devolve o id. Se o papel não for gravado, a conta é apagada. */
  criarAuditor(email: string, senha: string, execucao: string): Promise<string>
  /** Apaga a conta criada por esta execução (e-mail e marca conferidos de novo). Nunca lança. */
  apagar(id: string, email: string, execucao: string): Promise<Verificacao>
}

export interface GravadorDePapel {
  gravarAuditor(id: string): Promise<void>
}

const inicioDoId = (id: string) => `${id.slice(0, 8)}…`

/** Separado do Auth para os testes: a conferência da marca e a ordem (conta → papel → desfaz) valem para os dois. */
export function fonteDeEquipe(provedor: ProvedorDeContas, papel: GravadorDePapel): FonteDeEquipe {
  return {
    async criarAuditor(email, senha, execucao) {
      if (!email.endsWith(DOMINIO_DE_TESTE) || !email.includes(`-${execucao}-`)) {
        throw new ErroDeUso('O auditor do roteiro precisa de um e-mail de teste desta execução.')
      }
      const id = await provedor.criar(email, senha, { origem: 'teste', execucao })
      try {
        await papel.gravarAuditor(id)
      } catch {
        await provedor.apagar(id).catch(() => undefined)
        throw new ErroDeUso('Não foi possível dar o papel de auditor à conta de teste (a conta foi apagada).')
      }
      return id
    },

    async apagar(id, email, execucao) {
      try {
        const atual = await provedor.conta(id)
        const marca =
          typeof atual.marca === 'object' && atual.marca !== null ? (atual.marca as Record<string, unknown>) : {}
        const deTeste = atual.email === email && email.endsWith(DOMINIO_DE_TESTE)
        if (!deTeste || marca.origem !== 'teste' || marca.execucao !== execucao) {
          return {
            ok: false,
            evidencia: `auditor ${inicioDoId(id)} não apagado: e-mail ou marca de teste não conferem`,
          }
        }
        await provedor.apagar(id)
        return { ok: true, evidencia: `auditor de teste apagado (${inicioDoId(id)})` }
      } catch (erro) {
        const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
        return { ok: false, evidencia: `auditor ${inicioDoId(id)} não apagado (${motivo})` }
      }
    },
  }
}

/** A real: Auth do alvo (dev ou pilha local) e o papel gravado pela conexão do dono do banco. */
export function fonteDeEquipeDoAlvo(raiz: string, env: FonteDeEnv, alvo: AlvoDaApi): FonteDeEquipe {
  return fonteDeEquipe(provedorSupabase(alvo), {
    async gravarAuditor(id) {
      const sql = await conectarPeloAmbiente(raiz, env)
      try {
        await sql`
          insert into public.admin_roles (user_id, papel, nome, origem, convite_expira_em)
          values (${id}, 'auditor', '[teste] Auditor do roteiro', 'teste', now() + interval '1 hour')`
      } finally {
        await sql.end({ timeout: 5 })
      }
    },
  })
}
