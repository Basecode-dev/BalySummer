import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { ErroDeUso } from '../saida.ts'
import type { FonteDeEquipeComPapel, PapelDeTeste } from './equipe.ts'
import type { ChamadaDaCli, ExecutorDaCli, RespostaDaCli } from './executor.ts'
import type { ContaEncontrada, FonteDeContas } from './limpeza.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'

/**
 * Dublês dos roteiros 3 e 4 (só testes): a CLI de amanhã como as specs a descrevem (uma resposta por comando, com a
 * vez da chamada), a equipe de teste, as contas e os arquivos temporários. Nada aqui toca rede, banco ou disco.
 */

export const ALVO_DEV: AlvoDaApi = {
  modo: 'ligado',
  projeto: REF_DESENVOLVIMENTO,
  url: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
  chavePublicavel: 'publicavel',
  chaveSecreta: 'secreta',
}

export const ID_DO_PARTICIPANTE = 'aaaaaaaa-0000-4000-8000-000000000001'
const ID_DA_EQUIPE: Readonly<Record<PapelDeTeste, string>> = {
  auditor: 'dddddddd-0000-4000-8000-000000000004',
  logistica: 'eeeeeeee-0000-4000-8000-000000000005',
  gestao: 'ffffffff-0000-4000-8000-000000000006',
  leitura: '99999999-0000-4000-8000-000000000007',
}

export const okJson = (dados: unknown): RespostaDaCli => ({
  codigo: 0,
  saida: JSON.stringify({ ok: true, dados }),
  erro: '',
  ms: 5,
})

export const erroJson = (erro: string): RespostaDaCli => ({
  codigo: 1,
  saida: JSON.stringify({ ok: false, erro }),
  erro: '',
  ms: 5,
})

export type Resposta = (chamada: ChamadaDaCli, vez: number) => RespostaDaCli

export function valorDe(chamada: ChamadaDaCli | undefined, opcao: string): string | undefined {
  const args = chamada?.args ?? []
  const i = args.indexOf(opcao)
  return i < 0 ? undefined : args[i + 1]
}

export function nomeDoComando(chamada: ChamadaDaCli): string {
  const [area = '', acao = ''] = chamada.args
  return acao.startsWith('-') || acao === '' ? area : `${area} ${acao}`
}

/** Executor falso: responde pelo nome do comando; comando sem resposta = `comando_desconhecido`. */
export function cliFalsa(respostas: Readonly<Record<string, Resposta>>) {
  const chamadas: ChamadaDaCli[] = []
  const vezes = new Map<string, number>()
  const executor: ExecutorDaCli = (chamada) => {
    chamadas.push(chamada)
    const comando = nomeDoComando(chamada)
    const vez = (vezes.get(comando) ?? 0) + 1
    vezes.set(comando, vez)
    const responder = respostas[comando]
    return Promise.resolve(responder === undefined ? erroJson('comando_desconhecido') : responder(chamada, vez))
  }
  const por = (nome: string, vez = 1) => chamadas.filter((c) => nomeDoComando(c) === nome)[vez - 1]
  return { executor, chamadas, por }
}

export interface MembroCriado {
  readonly id: string
  readonly email: string
  readonly senha: string
  readonly execucao: string
  readonly papel: PapelDeTeste
  /** `admin_roles.adm` pedido pelo roteiro (faixas-adm). */
  readonly adm: boolean
}

/** Equipe, contas e arquivos falsos. A conta do participante fica no dev (P-076) a partir do primeiro `cupom url`. */
export function dublesDoMotor(chamadas: readonly ChamadaDaCli[], opcoes: { falharEquipe?: PapelDeTeste } = {}) {
  const apagadas: string[] = []
  const membros: MembroCriado[] = []
  const membrosApagados: string[] = []
  const contas: FonteDeContas = {
    buscarPorEmail(email) {
      const criar = chamadas.find((c) => nomeDoComando(c) === 'conta criar')
      const conta: ContaEncontrada | null =
        valorDe(criar, '--email') === email ? { id: ID_DO_PARTICIPANTE, email, criadaEm: new Date() } : null
      return Promise.resolve(conta)
    },
    temCupomOuFoto() {
      return Promise.resolve(chamadas.some((c) => nomeDoComando(c) === 'cupom url'))
    },
    apagar(id) {
      apagadas.push(id)
      return Promise.resolve()
    },
    existe(id) {
      return Promise.resolve(!apagadas.includes(id))
    },
  }
  const criarMembro: FonteDeEquipeComPapel['criarMembro'] = (email, senha, execucao, papel, extra = {}) => {
    if (opcoes.falharEquipe === papel) return Promise.reject(new ErroDeUso('papel não gravado'))
    membros.push({ id: ID_DA_EQUIPE[papel], email, senha, execucao, papel, adm: extra.adm === true })
    return Promise.resolve(ID_DA_EQUIPE[papel])
  }
  const equipe: FonteDeEquipeComPapel = {
    criarMembro,
    criarAuditor: (email, senha, execucao) => criarMembro(email, senha, execucao, 'auditor'),
    apagar(id) {
      membrosApagados.push(id)
      return Promise.resolve({ ok: true, evidencia: `conta da equipe de teste apagada (${id.slice(0, 8)}…)` })
    },
  }
  const fotos = new Map<string, Uint8Array>()
  const sessoesApagadas: string[] = []
  const arquivos: ArquivosDoRoteiro = {
    gravarFoto(nome, bytes) {
      const caminho = `C:\\tmp\\${nome}`
      fotos.set(caminho, bytes)
      return caminho
    },
    apagarFoto(caminho) {
      fotos.delete(caminho)
    },
    apagarSessoes(frente) {
      sessoesApagadas.push(frente)
    },
  }
  return { contas, equipe, arquivos, apagadas, membros, membrosApagados, fotos, sessoesApagadas }
}
