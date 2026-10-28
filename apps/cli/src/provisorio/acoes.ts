/**
 * Peças comuns das ações do app provisório: o ambiente (dependências reais, serviços com Storage, pastas das sessões),
 * o pedido que chega da página e a resposta que volta, com o rastro dos serviços chamados (nome, ✓/✗, código, tempo).
 * A resposta segue o formato do `--json` da CLI: `{ok:true, dados}` ou `{ok:false, erro, mensagem, campos?, aguarde_s?}`.
 */
import type { EnvApi, FonteDeEnv } from '@baly/core/config'
import type { ServicosDoCupom } from '@baly/core/cupom'
import type { ServicosDaModeracao } from '@baly/core/moderacao'
import { mensagem } from '@baly/core/nucleo'
import type { CodigoErro, Dependencias, Resultado } from '@baly/core/nucleo'
import { ErroAmbienteNaoPermitido, MENSAGEM_AMBIENTE_NAO_PERMITIDO } from '../dev/ambiente.ts'
import { ErroDeUso } from '../saida.ts'

export interface AmbienteDoApp {
  /** Raiz do repositório (a conexão com o banco dos atalhos de dev acha o certificado a partir dela). */
  readonly raiz: string
  /** O ambiente do processo, já com o arquivo de ambiente carregado (como a CLI). */
  readonly fonte: FonteDeEnv
  readonly env: EnvApi
  readonly deps: Dependencias
  readonly cupom: ServicosDoCupom
  readonly moderacao: ServicosDaModeracao
  /** Sessões dos participantes do app (`…\baly-cli\sessoes\app-provisorio\`). */
  readonly pastaClientes: string
  /** Sessões e cofre do TOTP da equipe de teste (`…\app-provisorio\equipe\`). */
  readonly pastaEquipe: string
}

/** O que a página manda: a ação (lista branca), a persona escolhida (rótulo do arquivo da sessão) e os dados. */
export interface Pedido {
  readonly persona: string | null
  readonly dados: Readonly<Record<string, unknown>>
}

export interface Passo {
  /** Serviço do `@baly/core` (ex.: `conta.criar`) ou etapa do app (ex.: `storage PUT`). */
  readonly servico: string
  readonly ok: boolean
  /** `ok` ou o código de erro (nunca dados). */
  readonly detalhe: string
  readonly ms: number
}

export type RespostaDaAcao =
  | { readonly ok: true; readonly dados: unknown; readonly passos: readonly Passo[] }
  | {
      readonly ok: false
      readonly erro: string
      readonly mensagem: string
      readonly campos?: Readonly<Record<string, string>>
      readonly aguarde_s?: number
      readonly passos: readonly Passo[]
    }

export type Acao = (amb: AmbienteDoApp, pedido: Pedido, rastro: Rastro) => Promise<RespostaDaAcao>

/** Texto do erro com os parâmetros que o protótipo usa ({s}, {idade}). */
export function textoDoErro(erro: CodigoErro, aguarde_s?: number): string {
  return mensagem(erro, { s: aguarde_s, idade: 18 })
}

/** Os serviços chamados por uma ação, na ordem, para a página mostrar o caminho percorrido. */
export class Rastro {
  readonly passos: Passo[] = []

  /** Chama um serviço do core e anota o resultado (só o código, nunca os dados). */
  async servico<T, E extends CodigoErro>(
    nome: string,
    chamar: () => Promise<Resultado<T, E>>,
  ): Promise<Resultado<T, E>> {
    const inicio = performance.now()
    const r = await chamar()
    this.anotar(nome, r.ok, r.ok ? 'ok' : r.erro, inicio)
    return r
  }

  /** Anota uma etapa do próprio app (o PUT no Storage, o código do TOTP do cofre de teste…). */
  anotar(servico: string, ok: boolean, detalhe: string, inicio: number): void {
    this.passos.push({ servico, ok, detalhe, ms: Math.round(performance.now() - inicio) })
  }

  sucesso(dados: unknown): RespostaDaAcao {
    return { ok: true, dados, passos: this.passos }
  }

  /** A falha de um serviço, no formato do `--json` da CLI. */
  falha(r: {
    readonly erro: CodigoErro
    readonly campos?: Readonly<Partial<Record<string, CodigoErro>>>
    readonly aguarde_s?: number
  }): RespostaDaAcao {
    // Cada campo com o texto do produto e o código, como a tela mostraria embaixo do campo.
    const campos = Object.fromEntries(
      Object.entries(r.campos ?? {})
        .filter((par): par is [string, CodigoErro] => typeof par[1] === 'string')
        .map(([campo, codigo]) => [campo, `${textoDoErro(codigo)} (${codigo})`]),
    )
    return {
      ok: false,
      erro: r.erro,
      mensagem: textoDoErro(r.erro, r.aguarde_s),
      ...(Object.keys(campos).length === 0 ? {} : { campos }),
      ...(r.aguarde_s === undefined ? {} : { aguarde_s: r.aguarde_s }),
      passos: this.passos,
    }
  }

  /** Recusa do próprio app (pedido mal formado, persona sem sessão…), com texto fixo. */
  recusa(erro: string, texto: string): RespostaDaAcao {
    return { ok: false, erro, mensagem: texto, passos: this.passos }
  }

  /** O resultado do serviço: os dados (opcionalmente transformados) ou a falha. */
  responder<T>(r: Resultado<T, CodigoErro>, transformar?: (dados: T) => unknown): RespostaDaAcao {
    if (!r.ok) return this.falha(r)
    return this.sucesso(transformar === undefined ? r.dados : transformar(r.dados))
  }
}

/**
 * Roda a ação; os erros esperados viram resposta com texto fixo: `ErroDeUso` (as mensagens da CLI, feitas para o
 * terminal, sem segredo) e o `ambiente_nao_permitido` dos atalhos de dev. O resto vira `erro_inesperado` só com o tipo
 * (a mensagem pode carregar dados); com `BALY_DEPURAR=1`, o terminal do servidor mostra a pilha.
 */
export async function rodarAcao(
  acao: Acao,
  amb: AmbienteDoApp,
  pedido: Pedido,
  aoFalhar: (erro: unknown) => void = () => undefined,
): Promise<RespostaDaAcao> {
  const rastro = new Rastro()
  try {
    return await acao(amb, pedido, rastro)
  } catch (erro) {
    if (erro instanceof ErroAmbienteNaoPermitido) {
      return rastro.recusa('ambiente_nao_permitido', MENSAGEM_AMBIENTE_NAO_PERMITIDO)
    }
    if (erro instanceof ErroDeUso) return rastro.recusa('uso', erro.message)
    aoFalhar(erro)
    const tipo = erro instanceof Error ? erro.name : 'desconhecido'
    return rastro.recusa(
      'erro_inesperado',
      `Erro inesperado no servidor do app (${tipo}). Veja o terminal com BALY_DEPURAR=1.`,
    )
  }
}

// ── Leitura dos dados do pedido ──────────────────────────────────────────────────────────────────────────────────

/** Texto do pedido, ou erro de uso com o nome do campo (o serviço confere o formato de verdade com o Zod). */
export function texto(dados: Pedido['dados'], campo: string, obrigatorio = true): string | undefined {
  const valor = dados[campo]
  if (valor === undefined || valor === null || valor === '') {
    if (obrigatorio) throw new ErroDeUso(`Preencha o campo "${campo}".`)
    return undefined
  }
  if (typeof valor !== 'string' || valor.length > 500) throw new ErroDeUso(`O campo "${campo}" precisa ser um texto.`)
  return valor
}

/** Inteiro positivo do pedido (id, quantidade…), ou erro de uso. */
export function inteiro(dados: Pedido['dados'], campo: string): number {
  const valor = dados[campo]
  const numero = typeof valor === 'string' && /^\d{1,15}$/.test(valor) ? Number(valor) : valor
  if (typeof numero !== 'number' || !Number.isSafeInteger(numero) || numero < 0) {
    throw new ErroDeUso(`O campo "${campo}" precisa ser um número inteiro.`)
  }
  return numero
}

/** Só os campos pedidos, como vieram (o esquema estrito do serviço recusa o resto). */
export function campos(dados: Pedido['dados'], nomes: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(nomes.filter((nome) => dados[nome] !== undefined).map((nome) => [nome, dados[nome]]))
}
