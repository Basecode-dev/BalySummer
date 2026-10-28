/**
 * Registros do `servico()` nas evidências (P-154). O núcleo chama o `falhou` das dependências com o nome do serviço, a
 * etapa e um detalhe sem dado pessoal (SQLSTATE, código do Auth, nome da exceção); o palco liga esse `falhou` aqui e
 * guarda o que cada chamada registrou junto da resposta dela. Numa corrida, as chamadas simultâneas não se misturam:
 * cada uma roda no seu `AsyncLocalStorage`. Assim, a evidência traz, para todo código inesperado, o detalhe registrado
 * naquela resposta, sem mudar o núcleo.
 *
 * As etapas da linha do serviço (Turnstile, sessão, papel, limite e registro de acesso) também são observadas: elas
 * recusam sem chamar o `falhou` (ex.: o limite devolve `erro_interno` quando o `rate_hit_srv` falha), e saber a etapa
 * já aponta onde procurar.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Dependencias, EtapaDoServico, RegistroDeFalha } from '@baly/core/nucleo'

export class RegistrosDoServico {
  readonly #chamada = new AsyncLocalStorage<RegistroDeFalha[]>()
  readonly #porResposta = new WeakMap<object, readonly RegistroDeFalha[]>()

  /** O `falhou` das dependências do palco. Fora de uma chamada observada (preparo, limpeza), fica de fora. */
  readonly anotar = (registro: RegistroDeFalha): void => {
    this.#chamada.getStore()?.push(registro)
  }

  /** Roda a chamada a um serviço e prende à resposta o que o serviço registrou durante ela. */
  async observar<T extends object>(chamada: () => Promise<T>): Promise<T> {
    const registros: RegistroDeFalha[] = []
    const resposta = await this.#chamada.run(registros, chamada)
    this.#porResposta.set(resposta, [...this.de(resposta), ...registros])
    return resposta
  }

  de(resposta: object): readonly RegistroDeFalha[] {
    return this.#porResposta.get(resposta) ?? []
  }
}

/** Uma etapa que recusa, com o código da recusa. */
function observarEtapa<A extends unknown[], R extends { readonly ok: boolean; readonly erro?: string }>(
  registros: RegistrosDoServico,
  etapa: EtapaDoServico,
  nome: string,
  dependencia: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args) => {
    const r = await dependencia(...args)
    if (!r.ok) registros.anotar({ servico: 'núcleo', etapa, detalhe: `${nome} → ${r.erro ?? '?'}` })
    return r
  }
}

/** As dependências do palco: o `falhou` (mantido o que já houver) e as etapas da linha do serviço observadas. */
export function dependenciasObservadas(deps: Dependencias, registros: RegistrosDoServico): Dependencias {
  const anterior = deps.falhou
  return {
    ...deps,
    falhou: (registro) => {
      anterior?.(registro)
      registros.anotar(registro)
    },
    turnstile: observarEtapa(registros, 'turnstile', 'turnstile', deps.turnstile),
    verificarSessao: observarEtapa(registros, 'sessao', 'verificarSessao', deps.verificarSessao),
    conferirPapel: observarEtapa(registros, 'papel', 'conferirPapel', deps.conferirPapel),
    consumirLimite: observarEtapa(registros, 'limite', 'consumirLimite', deps.consumirLimite),
    registrarAcesso: async (sessao, ctx, rota) => {
      const gravou = await deps.registrarAcesso(sessao, ctx, rota)
      if (!gravou) registros.anotar({ servico: 'núcleo', etapa: 'acesso', detalhe: `registrarAcesso ${rota} → falhou` })
      return gravou
    },
  }
}

const TAMANHO_DO_DETALHE = 120
const cortar = (texto: string) =>
  texto.length <= TAMANHO_DO_DETALHE ? texto : `${texto.slice(0, TAMANHO_DO_DETALHE - 1)}…`

interface Resposta {
  readonly ok: boolean
  readonly erro?: string
}

/**
 * Para as respostas recusadas com código fora de `esperados`: os `maximo` detalhes mais frequentes (código ← serviço
 * · etapa · detalhe, com a contagem de respostas) e, à parte, as que não registraram nada. Vazio sem código
 * inesperado: a evidência fica como era.
 */
export function detalhesDosInesperados(
  respostas: readonly Resposta[],
  esperados: readonly string[],
  registrosDe: (resposta: Resposta) => readonly RegistroDeFalha[],
  maximo = 3,
): string {
  const inesperadas = respostas.filter((r) => !r.ok && !esperados.includes(r.erro ?? ''))
  if (inesperadas.length === 0) return ''
  const comRegistro = new Map<string, number>()
  const semRegistro = new Map<string, number>()
  const somar = (mapa: Map<string, number>, chave: string) => mapa.set(chave, (mapa.get(chave) ?? 0) + 1)
  for (const r of inesperadas) {
    const codigo = r.erro ?? '?'
    const registros = registrosDe(r)
    if (registros.length === 0) somar(semRegistro, codigo)
    // O mesmo detalhe registrado duas vezes na mesma resposta conta uma.
    const distintos = new Set(registros.map((x) => `${codigo} ← ${x.servico} · ${x.etapa} · ${cortar(x.detalhe)}`))
    for (const chave of distintos) somar(comRegistro, chave)
  }
  const ordenados = [...comRegistro].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
  const partes = ordenados.slice(0, maximo).map(([chave, n]) => `${chave} ×${String(n)}`)
  if (ordenados.length > maximo) partes.push(`+${String(ordenados.length - maximo)} outro(s)`)
  for (const [codigo, n] of semRegistro) partes.push(`${codigo}: sem registro ×${String(n)}`)
  return `detalhe do serviço nos ${String(inesperadas.length)} código(s) inesperado(s): ${partes.join('; ')}`
}
