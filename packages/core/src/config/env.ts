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

export type OrigemVariavel = 'responsavel' | 'gerada'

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
}

const DEFINICOES = {
  SUPABASE_PROJECT_REF: {
    fase: 0,
    origem: 'responsavel',
    secreta: false,
    formato: '20 letras minúsculas ou números',
    esquema: z.string().regex(/^[a-z0-9]{20}$/),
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
  },
  SUPABASE_ACCESS_TOKEN: {
    fase: 0,
    origem: 'responsavel',
    secreta: true,
    formato: 'começa com sbp_',
    esquema: z.string().regex(/^sbp_\S{10,}$/),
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
} as const satisfies Record<string, DefinicaoVariavel>

export type NomeVariavel = keyof typeof DEFINICOES
export type Env = Readonly<Record<NomeVariavel, string>>
export type FonteDeEnv = Readonly<Record<string, string | undefined>>

const NOMES = Object.keys(DEFINICOES) as NomeVariavel[]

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
  const resultado = NOMES.filter((nome) => DEFINICOES[nome].fase <= ateFase).map((nome): ConferenciaVariavel => {
    const { origem, formato, esquema } = DEFINICOES[nome]
    const valor = fonte[nome]
    if (valor === undefined || valor.trim() === '') return { nome, origem, estado: 'em_branco' }
    if (!esquema.safeParse(valor).success) return { nome, origem, estado: 'formato_invalido', dica: formato }
    return { nome, origem, estado: 'ok' }
  })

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
    const partes = nome === 'APP_ENCRYPTION_KEY' ? valor.split(',').map((v) => v.replace(/^v\d+:/, '')) : [valor]
    // Trechos curtos demais casariam com texto comum e gerariam alarme falso.
    const trechos = partes.filter((trecho) => trecho.length >= 8)
    return trechos.length === 0 ? [] : [{ nome, trechos }]
  })
}

export class EnvInvalidoError extends Error {
  readonly variaveis: readonly NomeVariavel[]

  constructor(variaveis: readonly NomeVariavel[]) {
    super(`Variáveis ausentes ou inválidas no .env.local: ${variaveis.join(', ')}`)
    this.name = 'EnvInvalidoError'
    this.variaveis = variaveis
  }
}

/** Devolve as variáveis validadas ou lança `EnvInvalidoError` com os nomes (nunca os valores) do que falta. */
export function carregarEnv(fonte: FonteDeEnv = process.env, ateFase = 0): Env {
  const conferencia = conferirEnv(fonte, ateFase)
  const comProblema = conferencia.filter((v) => v.estado !== 'ok').map((v) => v.nome)
  if (comProblema.length > 0) throw new EnvInvalidoError(comProblema)

  return Object.fromEntries(conferencia.map((v) => [v.nome, fonte[v.nome] ?? ''])) as Env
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
