import 'server-only'
import { mensagem } from '@baly/core/mensagens'
import type {
  CodigoComum,
  CodigoErro,
  Contexto,
  Dependencias,
  Resultado,
  Servico,
  ServicoPublico,
} from '@baly/core/nucleo'

/**
 * Como o site chama um serviço de `@baly/core` (arquitetura do apps/web §1). A página ou a ação diz **qual** serviço e
 * monta a entrada campo a campo; o token (do cookie da área) e o contexto (IP, aparelho) já vêm presos ao chamador,
 * nunca do cliente. Toda falha volta com o texto de `@baly/core/mensagens` (a tela nunca mostra o código nem texto de
 * exceção).
 */

export interface CampoComErro {
  readonly erro: CodigoErro
  readonly mensagem: string
}

export interface RespostaOk<T> {
  readonly ok: true
  readonly dados: T
}

export interface RespostaFalha<C extends CodigoErro = never> {
  readonly ok: false
  readonly erro: C | CodigoComum
  /** O texto do contrato para o código (com `{s}` preenchido pelo `aguarde_s`). */
  readonly mensagem: string
  /** Só com `entrada_invalida`: o código e o texto de cada campo. */
  readonly campos?: Readonly<Record<string, CampoComErro>>
  /** Segundos de espera, nos limites e no reenvio. */
  readonly aguarde_s?: number
}

/** O formato que chega à tela: `{ ok: true, dados }` ou `{ ok: false, erro, mensagem, campos?, aguarde_s? }`. */
export type Resposta<T, C extends CodigoErro = never> = RespostaOk<T> | RespostaFalha<C>

/** O resultado do serviço no formato da tela. Os dados passam como estão: quem devolve ao cliente usa `limpar()`. */
export function paraResposta<T, C extends CodigoErro>(r: Resultado<T, C>): Resposta<T, C> {
  if (r.ok) return { ok: true, dados: r.dados }
  const falha: { -readonly [K in keyof RespostaFalha<C>]: RespostaFalha<C>[K] } = {
    ok: false,
    erro: r.erro,
    mensagem: mensagem(r.erro, r.aguarde_s === undefined ? {} : { s: r.aguarde_s }),
  }
  if (r.campos !== undefined) {
    const campos: Record<string, CampoComErro> = {}
    for (const [campo, codigo] of Object.entries(r.campos)) {
      if (codigo !== undefined) campos[campo] = { erro: codigo, mensagem: mensagem(codigo) }
    }
    falha.campos = campos
  }
  if (r.aguarde_s !== undefined) falha.aguarde_s = r.aguarde_s
  return falha
}

export function falhaInterna(): RespostaFalha {
  return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
}

/**
 * Serviços com usuário (participante ou equipe): o token do cookie da área e o contexto da requisição. `chamar` é
 * uma propriedade (não método): pode ser desestruturada (`const { chamar } = await participante()`).
 */
export interface Chamador {
  readonly chamar: <S, C extends CodigoErro = never>(
    servico: Servico<S, C>,
    entrada: unknown,
  ) => Promise<Resposta<S, C>>
}

/** Serviços sem usuário (cadastro, entrar, leituras públicas): só o contexto. */
export interface ChamadorPublico {
  readonly chamar: <S, C extends CodigoErro = never>(
    servico: ServicoPublico<S, C>,
    entrada: unknown,
  ) => Promise<Resposta<S, C>>
}

/** O `servico()` do núcleo já não lança; se algo lançar mesmo assim, a tela recebe `erro_interno` e nada mais. */
async function protegido<S, C extends CodigoErro>(executar: () => Promise<Resultado<S, C>>): Promise<Resposta<S, C>> {
  try {
    return paraResposta(await executar())
  } catch (erro) {
    process.stderr.write(`[baly] chamada · lancou · ${erro instanceof Error ? erro.name : 'desconhecido'}\n`)
    return falhaInterna()
  }
}

export function criarChamador(deps: Dependencias, token: string | null, ctx: Contexto): Chamador {
  return {
    chamar: (servico, entrada) => protegido(() => servico(deps, { entrada, token, ctx })),
  }
}

export function criarChamadorPublico(deps: Dependencias, ctx: Contexto): ChamadorPublico {
  return {
    chamar: (servico, entrada) => protegido(() => servico(deps, { entrada, ctx })),
  }
}

/**
 * Quando nem dá para montar o chamador (variável de ambiente faltando, IP inválido na Vercel): toda chamada responde
 * `erro_interno`, em vez de a página quebrar sem mensagem.
 */
export const chamadorQueFalha: Chamador & ChamadorPublico = {
  chamar: () => Promise.resolve(falhaInterna()),
}

/** Monta o chamador e, se a montagem lançar, registra só o nome do erro e devolve o `chamadorQueFalha`. */
export function chamadorSeguro<T extends Chamador | ChamadorPublico>(montar: () => T): T | typeof chamadorQueFalha {
  try {
    return montar()
  } catch (erro) {
    process.stderr.write(`[baly] chamador · montagem · ${erro instanceof Error ? erro.name : 'desconhecido'}\n`)
    return chamadorQueFalha
  }
}
