/**
 * Lista branca do front de aceite: o navegador manda só um identificador ("roteiro-2", "explorar-entrar",
 * "ataque-idor") e o servidor monta os argumentos da CLI a partir desta tabela fixa. A única entrada livre é o CEP,
 * validada antes de virar argumento. Testes: `comandos.test.ts`.
 */
import { normalizarCep } from './seguranca.ts'

export type TipoDeComando = 'roteiro' | 'ataque' | 'explorar'

/** Pasta das sessões da CLI usadas pelo front: `%LOCALAPPDATA%\baly-cli\sessoes\aceite\`. */
export const FRENTE_DO_FRONT = 'aceite'
/** A sessão de rótulo fixo do modo "explorar como participante". */
export const SESSAO_DO_FRONT = 'aceite-participante'

const MINUTO = 60_000
/** Roteiros e ataques levam de segundos a alguns minutos; passou disso, o processo é encerrado. */
const TEMPO_LONGO = 6 * MINUTO
/** Um comando do modo explorar é uma chamada só. */
const TEMPO_CURTO = 90_000

interface Definicao {
  readonly tipo: TipoDeComando
  /** Sem o `--json`, que vai sempre no fim. */
  readonly args: readonly string[]
  readonly tempoLimiteMs: number
  /** Só o `explorar-cep`: o CEP validado entra depois destes argumentos. */
  readonly comCep?: true
  /** Comando público (sem sessão): não leva o `--sessao`. */
  readonly publico?: true
}

const SESSAO = ['--sessao', SESSAO_DO_FRONT] as const

const roteiro = (n: string): Definicao => ({ tipo: 'roteiro', args: ['roteiro', n], tempoLimiteMs: TEMPO_LONGO })
const ataque = (fase: string): Definicao => ({
  tipo: 'ataque',
  args: ['ataque', fase],
  tempoLimiteMs: TEMPO_LONGO,
})
const explorar = (args: readonly string[], extra: Partial<Definicao> = {}): Definicao => ({
  tipo: 'explorar',
  args,
  tempoLimiteMs: TEMPO_CURTO,
  ...extra,
})

/** Um `Map` (e não um objeto): `__proto__`, `constructor` e afins nunca viram comando. */
const COMANDOS: ReadonlyMap<string, Definicao> = new Map<string, Definicao>([
  ['roteiro-1', roteiro('1')],
  ['roteiro-2', roteiro('2')],
  ['roteiro-3', roteiro('3')],
  ['roteiro-4', roteiro('4')],
  ['roteiro-painel', roteiro('painel')],
  ...[
    'matriz',
    'fase0',
    'fase1',
    'cupom',
    'leituras',
    'conta',
    'idor',
    'moderacao',
    'painel',
    'corridas',
    'acessos',
    'foto',
  ].map((fase) => [`ataque-${fase}`, ataque(fase)] as const),
  ['explorar-criar', explorar(['conta', 'criar', '--persona', '--aceite-termos'])],
  ['explorar-confirmar', explorar(['conta', 'confirmar', '--codigo-dev'])],
  ['explorar-entrar', explorar(['conta', 'entrar'])],
  ['explorar-resumo', explorar(['conta', 'resumo'])],
  ['explorar-perfil', explorar(['conta', 'perfil'])],
  ['explorar-cartela', explorar(['cartela'])],
  ['explorar-regras', explorar(['regras'], { publico: true })],
  ['explorar-catalogo', explorar(['catalogo'], { publico: true })],
  ['explorar-premios', explorar(['premios', 'listar', '--logado'])],
  ['explorar-historico-cupons', explorar(['historico', 'cupons'])],
  ['explorar-historico-resgates', explorar(['historico', 'resgates'])],
  ['explorar-avisos', explorar(['avisos', 'listar'])],
  ['explorar-cep', explorar(['endereco', 'cep'], { comCep: true })],
  ['explorar-sair', explorar(['conta', 'sair'])],
  ['explorar-resumo-depois', explorar(['conta', 'resumo'])],
  ['explorar-apagar', explorar(['conta', 'apagar-teste', '--confirmar'])],
])

export function idsDosComandos(): readonly string[] {
  return [...COMANDOS.keys()]
}

function argumentos(def: Definicao, cep: string | null): string[] {
  return [
    ...def.args,
    ...(cep === null ? [] : [cep]),
    ...(def.tipo === 'explorar' && def.publico !== true ? SESSAO : []),
    '--json',
  ]
}

/** O comando equivalente no terminal, para a equipe aprender (o CEP de exemplo no `explorar-cep`). */
export function equivalente(id: string): string {
  const def = COMANDOS.get(id)
  if (def === undefined) return ''
  const linha = `pnpm cli ${argumentos(def, def.comCep === true ? '01001000' : null).join(' ')}`
  return def.tipo === 'explorar' ? `${linha}   (com BALY_CLI_FRENTE=${FRENTE_DO_FRONT})` : linha
}

export type Montagem =
  | {
      readonly ok: true
      readonly id: string
      readonly tipo: TipoDeComando
      readonly args: readonly string[]
      readonly env: Readonly<Record<string, string>>
      readonly tempoLimiteMs: number
      readonly equivalente: string
    }
  | { readonly ok: false; readonly erro: 'comando_desconhecido' | 'parametros_invalidos' | 'cep_invalido' }

const ehObjeto = (valor: unknown): valor is Readonly<Record<string, unknown>> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

/**
 * `{id, parametros?}` do navegador → argumentos da CLI. Recusa identificador fora da tabela, campo a mais e
 * parâmetro onde ele não cabe; o CEP só no `explorar-cep`, e só se for um CEP.
 */
export function montarChamada(pedido: unknown): Montagem {
  if (!ehObjeto(pedido)) return { ok: false, erro: 'comando_desconhecido' }
  const { id, parametros } = pedido
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return { ok: false, erro: 'comando_desconhecido' }
  const def = COMANDOS.get(id)
  if (def === undefined) return { ok: false, erro: 'comando_desconhecido' }
  if (Object.keys(pedido).some((chave) => chave !== 'id' && chave !== 'parametros')) {
    return { ok: false, erro: 'parametros_invalidos' }
  }

  let cep: string | null = null
  if (def.comCep === true) {
    if (parametros === undefined) return { ok: false, erro: 'cep_invalido' }
    if (!ehObjeto(parametros) || Object.keys(parametros).some((chave) => chave !== 'cep')) {
      return { ok: false, erro: 'parametros_invalidos' }
    }
    cep = normalizarCep(parametros.cep)
    if (cep === null) return { ok: false, erro: 'cep_invalido' }
  } else if (parametros !== undefined) {
    return { ok: false, erro: 'parametros_invalidos' }
  }

  return {
    ok: true,
    id,
    tipo: def.tipo,
    args: argumentos(def, cep),
    env: { BALY_CLI_FRENTE: FRENTE_DO_FRONT },
    tempoLimiteMs: def.tempoLimiteMs,
    equivalente: equivalente(id),
  }
}
