/**
 * A equipe de teste dos roteiros 2 a 4 (S-02, S-06, S-07): auditor e logística nascem como as contas de teste da
 * semana, pela API de administração do Auth (já confirmadas, com a marca de teste em `app_metadata`) e com o papel em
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

/** Papéis que os roteiros dão às contas de teste (S-02). */
export type PapelDeTeste = 'auditor' | 'logistica' | 'gestao' | 'leitura'

export interface OpcoesDoMembroDeTeste {
  /**
   * `admin_roles.adm` (faixas-adm, S-09): o administrador, único que cria, edita, ativa e apaga faixas. Só vale para o
   * auditor (o banco ignora a marca em outro papel) e só na conta de teste que a própria execução cria.
   */
  readonly adm?: boolean
}

/** Roteiros 3 e 4: qualquer papel da equipe (o 3 precisa da logística além do auditor). */
export interface FonteDeEquipeComPapel extends FonteDeEquipe {
  criarMembro(
    email: string,
    senha: string,
    execucao: string,
    papel: PapelDeTeste,
    opcoes?: OpcoesDoMembroDeTeste,
  ): Promise<string>
}

export interface GravadorDePapel {
  gravarPapel(id: string, papel: PapelDeTeste, adm: boolean): Promise<void>
}

const NOME_DO_PAPEL: Readonly<Record<PapelDeTeste, string>> = {
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

/** Nome gravado em `admin_roles.nome`: aparece na auditoria como autor ("[teste] A."). */
export function nomeDoMembroDeTeste(papel: PapelDeTeste): string {
  return `[teste] ${NOME_DO_PAPEL[papel]} do roteiro`
}

const inicioDoId = (id: string) => `${id.slice(0, 8)}…`

/** Separado do Auth para os testes: a conferência da marca e a ordem (conta → papel → desfaz) valem para os dois. */
export function fonteDeEquipe(provedor: ProvedorDeContas, gravador: GravadorDePapel): FonteDeEquipeComPapel {
  async function criarMembro(
    email: string,
    senha: string,
    execucao: string,
    papel: PapelDeTeste,
    opcoes: OpcoesDoMembroDeTeste = {},
  ) {
    if (!email.endsWith(DOMINIO_DE_TESTE) || !email.includes(`-${execucao}-`)) {
      throw new ErroDeUso('A equipe do roteiro precisa de um e-mail de teste desta execução.')
    }
    if (opcoes.adm === true && papel !== 'auditor') {
      throw new ErroDeUso('Só o auditor de teste pode ser administrador (admin_roles.adm).')
    }
    const id = await provedor.criar(email, senha, { origem: 'teste', execucao })
    try {
      await gravador.gravarPapel(id, papel, opcoes.adm === true)
    } catch {
      await provedor.apagar(id).catch(() => undefined)
      throw new ErroDeUso(`Não foi possível dar o papel ${papel} à conta de teste (a conta foi apagada).`)
    }
    return id
  }
  return {
    criarMembro,
    criarAuditor: (email, senha, execucao) => criarMembro(email, senha, execucao, 'auditor'),

    async apagar(id, email, execucao) {
      try {
        const atual = await provedor.conta(id)
        const marca =
          typeof atual.marca === 'object' && atual.marca !== null ? (atual.marca as Record<string, unknown>) : {}
        const deTeste = atual.email === email && email.endsWith(DOMINIO_DE_TESTE)
        if (!deTeste || marca.origem !== 'teste' || marca.execucao !== execucao) {
          return {
            ok: false,
            evidencia: `conta da equipe ${inicioDoId(id)} não apagada: e-mail ou marca de teste não conferem`,
          }
        }
        await provedor.apagar(id)
        return { ok: true, evidencia: `conta da equipe de teste apagada (${inicioDoId(id)})` }
      } catch (erro) {
        const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
        return { ok: false, evidencia: `conta da equipe ${inicioDoId(id)} não apagada (${motivo})` }
      }
    },
  }
}

/**
 * A real: Auth do alvo (dev ou pilha local) e o papel gravado pela conexão do dono do banco. A marca de administrador
 * só entra na linha nova (`origem = 'teste'`) da conta que esta execução acabou de criar.
 */
export function fonteDeEquipeDoAlvo(raiz: string, env: FonteDeEnv, alvo: AlvoDaApi): FonteDeEquipeComPapel {
  return fonteDeEquipe(provedorSupabase(alvo), {
    async gravarPapel(id, papel, adm) {
      const sql = await conectarPeloAmbiente(raiz, env)
      try {
        await sql`
          insert into public.admin_roles (user_id, papel, nome, origem, convite_expira_em, adm)
          values (${id}, ${papel}, ${nomeDoMembroDeTeste(papel)}, 'teste', now() + interval '1 hour', ${adm})`
      } finally {
        await sql.end({ timeout: 5 })
      }
    },
  })
}
