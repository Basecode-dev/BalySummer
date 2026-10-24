import { isAbsolute, resolve } from 'node:path'
import { z } from 'zod'

/**
 * Variáveis de ambiente do projeto (GUIA-MANUAL §16).
 *
 * Regra do módulo: nenhum valor sai daqui em mensagem de erro, log ou saída da CLI. Quem consome recebe só o nome
 * da variável, o estado e uma dica fixa de formato.
 */

const BASE64_DE_32_BYTES = /^[A-Za-z0-9+/]{43}=$/

function ehChaveDe32Bytes(valor: string): boolean {
  return BASE64_DE_32_BYTES.test(valor) && Buffer.from(valor, 'base64').length === 32
}

/**
 * Chaveiro de criptografia com versão, para permitir rotação sem perder o que já foi cifrado:
 * `v1:<base64>` e, depois de uma rotação, `v1:<base64>,v2:<base64>`.
 */
function ehChaveiro(valor: string): boolean {
  const versoes = new Set<string>()
  for (const entrada of valor.split(',')) {
    const partes = /^(v[1-9][0-9]*):(.+)$/.exec(entrada)
    const versao = partes?.[1]
    const chave = partes?.[2]
    if (versao === undefined || chave === undefined || versoes.has(versao) || !ehChaveDe32Bytes(chave)) return false
    versoes.add(versao)
  }
  return true
}

/** Pilha local da Supabase (CI): só endereço de loopback, sem caminho, usuário ou consulta. */
function ehUrlDeLoopback(valor: string): boolean {
  if (!URL.canParse(valor)) return false
  const url = new URL(valor)
  const http = url.protocol === 'http:' || url.protocol === 'https:'
  return http && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && valor === url.origin
}

export type OrigemVariavel = 'responsavel' | 'gerada'

/** `remoto`: projeto do Supabase (dev `BalySummer`); `local`: pilha local do CI (`BALY_MODO=local`). */
export type ModoAmbiente = 'remoto' | 'local'

/** O projeto de desenvolvimento (`BalySummer`): só dados sintéticos e nunca vira produção (D37). */
export const REF_DESENVOLVIMENTO = 'secupwrdwffdslkfnkja'

/** Segredos de teste públicos da Cloudflare (sempre aprova, sempre recusa, token já usado). Só no desenvolvimento. */
export const TURNSTILE_SEGREDOS_DE_TESTE: readonly string[] = ['1x', '2x', '3x'].map(
  (prefixo) => `${prefixo}${'0'.repeat(31)}AA`,
)

interface DefinicaoVariavel {
  /** Fase a partir da qual a variável é obrigatória. */
  readonly fase: number
  /** Quem preenche: o responsável (painéis dos serviços) ou a própria CLI (chaves geradas). */
  readonly origem: OrigemVariavel
  /** Verdadeiro para credenciais: o valor nunca pode aparecer em arquivo versionado, log ou saída. */
  readonly secreta: boolean
  /** Dica exibida quando o formato não confere. Nunca contém o valor. */
  readonly formato: string
  readonly esquema: z.ZodType<string>
  /** Só existe no modo remoto (administração do projeto); a pilha local não tem. */
  readonly soRemoto?: true
}

const DEFINICOES = {
  SUPABASE_PROJECT_REF: {
    fase: 0,
    origem: 'responsavel',
    secreta: false,
    formato: '20 letras minúsculas ou números',
    esquema: z.string().regex(/^[a-z0-9]{20}$/),
    soRemoto: true,
  },
  SUPABASE_URL: {
    fase: 0,
    origem: 'responsavel',
    secreta: false,
    formato: 'https://<project-ref>.supabase.co',
    esquema: z.string().regex(/^https:\/\/[a-z0-9]{20}\.supabase\.co$/),
  },
  SUPABASE_PUBLISHABLE_KEY: {
    fase: 0,
    origem: 'responsavel',
    secreta: false,
    formato: 'começa com sb_publishable_',
    esquema: z.string().regex(/^sb_publishable_\S{10,}$/),
  },
  SUPABASE_SECRET_KEY: {
    fase: 0,
    origem: 'responsavel',
    secreta: true,
    formato: 'começa com sb_secret_',
    esquema: z.string().regex(/^sb_secret_\S{10,}$/),
  },
  SUPABASE_DB_PASSWORD: {
    fase: 0,
    origem: 'responsavel',
    secreta: true,
    formato: 'senha do banco, sem espaços',
    esquema: z.string().regex(/^\S+$/),
    soRemoto: true,
  },
  SUPABASE_ACCESS_TOKEN: {
    fase: 0,
    origem: 'responsavel',
    secreta: true,
    formato: 'começa com sbp_',
    esquema: z.string().regex(/^sbp_\S{10,}$/),
    soRemoto: true,
  },
  APP_ENCRYPTION_KEY: {
    fase: 0,
    origem: 'gerada',
    secreta: true,
    formato: 'v1:<32 bytes em base64>',
    esquema: z.string().refine(ehChaveiro),
  },
  CPF_HMAC_PEPPER: {
    fase: 0,
    origem: 'gerada',
    secreta: true,
    formato: '32 bytes em base64',
    esquema: z.string().refine(ehChaveDe32Bytes),
  },
  // Fase 2 (conta): só quem valida o Turnstile exige; os comandos de antes continuam rodando sem ela.
  TURNSTILE_SECRET_KEY: {
    fase: 2,
    origem: 'responsavel',
    secreta: true,
    formato:
      'chave secreta do Turnstile (painel da Cloudflare); no dev, a de teste 1x0000000000000000000000000000000AA',
    esquema: z.string().regex(/^[0-9]x[0-9A-Za-z_-]{20,80}$/),
  },
} as const satisfies Record<string, DefinicaoVariavel>

type Definicoes = typeof DEFINICOES
export type NomeVariavel = keyof Definicoes
type NomeDaFase0 = { [N in NomeVariavel]: Definicoes[N]['fase'] extends 0 ? N : never }[NomeVariavel]
/** O que `carregarEnv()` devolve: as variáveis da fase 0 (as de fases seguintes têm leitores próprios). */
export type Env = Readonly<Record<NomeDaFase0, string>>
export type FonteDeEnv = Readonly<Record<string, string | undefined>>

const NOMES = Object.keys(DEFINICOES) as NomeVariavel[]

const ESQUEMA_URL_LOCAL = z.string().refine(ehUrlDeLoopback)

/** Lê `BALY_MODO`: vazio ou `remoto` = projeto do Supabase; `local` = pilha local do CI. */
export function modoDoAmbiente(fonte: FonteDeEnv = process.env): ModoAmbiente {
  const valor = fonte.BALY_MODO?.trim() ?? ''
  if (valor === '' || valor === 'remoto') return 'remoto'
  if (valor === 'local') return 'local'
  throw new EnvInvalidoError(['BALY_MODO'])
}

/** Desenvolvimento = pilha local ou o `BalySummer`. É onde as chaves de teste (Turnstile) são aceitas. */
export function ehAmbienteDeDesenvolvimento(ambiente: {
  readonly modo: ModoAmbiente
  readonly ref: string | null
}): boolean {
  return ambiente.modo === 'local' || ambiente.ref === REF_DESENVOLVIMENTO
}

export type EstadoVariavel = 'ok' | 'em_branco' | 'formato_invalido'

export interface ConferenciaVariavel {
  readonly nome: NomeVariavel
  readonly origem: OrigemVariavel
  readonly estado: EstadoVariavel
  /** Presente só quando o formato não confere. */
  readonly dica?: string
}

/** Confere presença e formato de cada variável exigida até a fase informada, sem expor valores. */
export function conferirEnv(fonte: FonteDeEnv, ateFase = 0): ConferenciaVariavel[] {
  const nomes = NOMES.filter((nome) => DEFINICOES[nome].fase <= ateFase)
  return conferir(fonte, nomes, modoDoAmbiente(fonte))
}

function conferir(fonte: FonteDeEnv, nomes: readonly NomeVariavel[], modo: ModoAmbiente): ConferenciaVariavel[] {
  const aplicaveis = nomes.filter((nome) => modo === 'remoto' || !('soRemoto' in DEFINICOES[nome]))
  const resultado = aplicaveis.map((nome): ConferenciaVariavel => {
    const { origem, formato, esquema } = DEFINICOES[nome]
    const urlLocal = modo === 'local' && nome === 'SUPABASE_URL'
    const valor = fonte[nome]
    if (valor === undefined || valor.trim() === '') return { nome, origem, estado: 'em_branco' }
    if (!(urlLocal ? ESQUEMA_URL_LOCAL : esquema).safeParse(valor).success) {
      const dica = urlLocal ? 'http://127.0.0.1:<porta> (pilha local, só loopback)' : formato
      return { nome, origem, estado: 'formato_invalido', dica }
    }
    return { nome, origem, estado: 'ok' }
  })
  if (modo === 'local') return resultado

  // A URL precisa ser a do próprio projeto: evita apontar a CLI, sem querer, para outro projeto do Supabase.
  const ref = resultado.find((v) => v.nome === 'SUPABASE_PROJECT_REF')
  const indiceUrl = resultado.findIndex((v) => v.nome === 'SUPABASE_URL')
  const url = resultado[indiceUrl]
  if (ref?.estado === 'ok' && url?.estado === 'ok') {
    const esperado = `https://${fonte.SUPABASE_PROJECT_REF ?? ''}.supabase.co`
    if (fonte.SUPABASE_URL !== esperado) {
      resultado[indiceUrl] = {
        nome: 'SUPABASE_URL',
        origem: url.origem,
        estado: 'formato_invalido',
        dica: 'não corresponde ao SUPABASE_PROJECT_REF',
      }
    }
  }

  return resultado
}

export interface SegredoPresente {
  readonly nome: NomeVariavel
  /** Trechos que identificam o segredo. No chaveiro, um por versão (só a chave, sem o prefixo `vN:`). */
  readonly trechos: readonly string[]
}

/**
 * Credenciais preenchidas na fonte, para quem precisa garantir que elas não vazaram (varredura do Git, testes de
 * saída da CLI). Quem chama não pode exibir os trechos: só o nome.
 */
export function segredosPresentes(fonte: FonteDeEnv): SegredoPresente[] {
  return NOMES.filter((nome) => DEFINICOES[nome].secreta).flatMap((nome) => {
    const valor = fonte[nome]?.trim() ?? ''
    // As chaves de teste da Cloudflare são públicas (estão na documentação e no código): não são vazamento.
    if (nome === 'TURNSTILE_SECRET_KEY' && TURNSTILE_SEGREDOS_DE_TESTE.includes(valor)) return []
    const partes = nome === 'APP_ENCRYPTION_KEY' ? valor.split(',').map((v) => v.replace(/^v\d+:/, '')) : [valor]
    // Trechos curtos demais casariam com texto comum e gerariam alarme falso.
    const trechos = partes.filter((trecho) => trecho.length >= 8)
    return trechos.length === 0 ? [] : [{ nome, trechos }]
  })
}

export class EnvInvalidoError extends Error {
  readonly variaveis: readonly (NomeVariavel | 'BALY_MODO')[]

  constructor(variaveis: readonly (NomeVariavel | 'BALY_MODO')[], mensagem?: string) {
    super(mensagem ?? `Variáveis ausentes ou inválidas no .env.local: ${variaveis.join(', ')}`)
    this.name = 'EnvInvalidoError'
    this.variaveis = variaveis
  }
}

/** Devolve as variáveis validadas ou lança `EnvInvalidoError` com os nomes (nunca os valores) do que falta. */
export function carregarEnv(fonte: FonteDeEnv = process.env, ateFase = 0): Env {
  if (modoDoAmbiente(fonte) === 'local') {
    const motivo = 'Este comando usa o projeto remoto do Supabase e não roda com BALY_MODO=local.'
    throw new EnvInvalidoError(['BALY_MODO'], motivo)
  }
  const conferencia = conferirEnv(fonte, ateFase)
  const comProblema = conferencia.filter((v) => v.estado !== 'ok').map((v) => v.nome)
  if (comProblema.length > 0) throw new EnvInvalidoError(comProblema)

  return Object.fromEntries(conferencia.map((v) => [v.nome, fonte[v.nome] ?? ''])) as Env
}

const NOMES_DA_API = [
  'SUPABASE_PROJECT_REF',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'APP_ENCRYPTION_KEY',
  'CPF_HMAC_PEPPER',
] as const satisfies readonly NomeDaFase0[]

/** O que os serviços precisam para rodar (CLI, CI ou servidor do site): sem senha do banco nem token de gestão. */
export interface EnvApi extends Readonly<
  Record<Exclude<(typeof NOMES_DA_API)[number], 'SUPABASE_PROJECT_REF'>, string>
> {
  readonly modo: ModoAmbiente
  /** Ref do projeto; `null` na pilha local. */
  readonly ref: string | null
}

/**
 * Variáveis dos serviços, nos dois modos. No remoto, a URL precisa ser a do `SUPABASE_PROJECT_REF`; no local
 * (`BALY_MODO=local`, CI), a URL precisa ser de loopback e as chaves são as da pilha local.
 */
export function carregarEnvApi(fonte: FonteDeEnv = process.env): EnvApi {
  const modo = modoDoAmbiente(fonte)
  const comProblema = conferir(fonte, NOMES_DA_API, modo)
    .filter((v) => v.estado !== 'ok')
    .map((v) => v.nome)
  if (comProblema.length > 0) throw new EnvInvalidoError(comProblema)
  const valor = (nome: (typeof NOMES_DA_API)[number]) => fonte[nome] ?? ''
  return {
    modo,
    ref: modo === 'local' ? null : valor('SUPABASE_PROJECT_REF'),
    SUPABASE_URL: valor('SUPABASE_URL'),
    SUPABASE_PUBLISHABLE_KEY: valor('SUPABASE_PUBLISHABLE_KEY'),
    SUPABASE_SECRET_KEY: valor('SUPABASE_SECRET_KEY'),
    APP_ENCRYPTION_KEY: valor('APP_ENCRYPTION_KEY'),
    CPF_HMAC_PEPPER: valor('CPF_HMAC_PEPPER'),
  }
}

/** Segredo do Turnstile, lido só por quem o valida. Lança `EnvInvalidoError` com o nome, nunca com o valor. */
export function lerSegredoTurnstile(fonte: FonteDeEnv = process.env): string {
  const [conferencia] = conferir(fonte, ['TURNSTILE_SECRET_KEY'], 'remoto')
  if (conferencia?.estado !== 'ok') throw new EnvInvalidoError(['TURNSTILE_SECRET_KEY'])
  return fonte.TURNSTILE_SECRET_KEY ?? ''
}

export interface ArquivoDeAmbiente {
  readonly caminho: string
  /** Verdadeiro quando veio de `BALY_ENV_FILE`: aí o arquivo é obrigatório. */
  readonly explicito: boolean
}

/**
 * Onde ler as credenciais do desenvolvimento. `BALY_ENV_FILE` aponta para um arquivo fora do repositório e permite
 * rodar a CLI de uma worktree, que não tem `.env.local`. Sem ela, vale o `.env.local` da raiz (opcional).
 */
export function arquivoDeAmbiente(raiz: string, fonte: FonteDeEnv = process.env): ArquivoDeAmbiente {
  const indicado = fonte.BALY_ENV_FILE?.trim() ?? ''
  if (indicado === '') return { caminho: resolve(raiz, '.env.local'), explicito: false }
  if (!isAbsolute(indicado)) throw new Error('BALY_ENV_FILE precisa ser um caminho absoluto.')
  return { caminho: indicado, explicito: true }
}
