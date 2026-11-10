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

/**
 * `ligado`: o projeto do Supabase das variáveis `SUPABASE_*` (no dev, o `BalySummer`); `local`: a pilha local do CI
 * (`BALY_MODO=local`), com as variáveis da frente M (`BALY_API_URL`, `BALY_PUBLISHABLE_KEY`, `BALY_SECRET_KEY`; o
 * banco, `BALY_DB_URL`, é lido pela CLI em `apps/cli/src/banco/destino.ts`).
 */
export type ModoAmbiente = 'ligado' | 'local'

/** Gateway da pilha local da Supabase CLI (`supabase start`), quando `BALY_API_URL` vem vazia. */
export const API_LOCAL_PADRAO = 'http://127.0.0.1:54321'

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
}

/** Os dois SMTP (09/11): o Google Workspace da Baly (principal) e a Resend (reserva). */
export const PROVEDORES_DO_SMTP = ['google', 'resend'] as const
/** Relay do Workspace (ligado no Admin Console, ~10 mil por dia) ou o Gmail comum (~2 mil por dia). */
export const HOSTS_SMTP_DO_GOOGLE = ['smtp-relay.gmail.com', 'smtp.gmail.com'] as const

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
  // Fase 2 (conta): só quem valida o Turnstile exige; os comandos de antes continuam rodando sem ela.
  TURNSTILE_SECRET_KEY: {
    fase: 2,
    origem: 'responsavel',
    secreta: true,
    formato:
      'chave secreta do Turnstile (painel da Cloudflare); no dev, a de teste 1x0000000000000000000000000000000AA',
    esquema: z.string().regex(/^[0-9]x[0-9A-Za-z_-]{20,80}$/),
  },
  // Fase 2 (P-028): HMAC dos contadores e dos sinais (IP, aparelho, e-mail), com prefixo por uso. Gerada localmente,
  // como o chaveiro e o pepper; só quem usa limite, registro de acesso ou sinais exige.
  SIGNALS_HMAC_KEY: {
    fase: 2,
    origem: 'gerada',
    secreta: true,
    formato: '32 bytes em base64',
    esquema: z.string().refine(ehChaveDe32Bytes),
  },
  // resgate_confirmado: o e-mail de confirmação do resgate sai pelo SMTP da Resend (08/11), com os
  // mesmos nomes do SMTP do Auth (`supabase/config.toml`, [auth.email.smtp]). Só o job do servidor lê (`lerConfigSmtp`);
  // sem elas (dev e testes), nada é enviado e a fila fica como está. Fase alta: nenhum comando exige.
  SMTP_USER: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: 'sempre `resend` (o usuário do SMTP da Resend)',
    esquema: z.literal('resend'),
  },
  SMTP_PASS: {
    fase: 9,
    origem: 'responsavel',
    secreta: true,
    formato: 'chave da Resend só de envio (`re_…`, até 200 caracteres)',
    esquema: z.string().regex(/^re_[A-Za-z0-9_-]{8,197}$/),
  },
  SMTP_ADMIN_EMAIL: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: 'e-mail do remetente (no domínio verificado na Resend)',
    esquema: z.string().regex(/^[^\s@<>"',;]{1,64}@[A-Za-z0-9.-]{1,253}$/),
  },
  SMTP_SENDER_NAME: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: 'nome do remetente, até 80 caracteres, sem aspas nem < > (o mesmo nos dois serviços)',
    esquema: z.string().regex(/^[^\r\n<>"\\]{1,80}$/),
  },
  // 09/11 (decisão do responsável): o Google Workspace da Baly como SMTP principal e a Resend de reserva. A escolha é
  // `SMTP_PROVEDOR`; as do Google são as da Resend com `_GOOGLE` (o nome do remetente é comum). O Google não aceita a
  // senha da conta desde 14/03/2025: só a senha de app (com a verificação em duas etapas ligada na conta).
  SMTP_PROVEDOR: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: '`google` ou `resend`: o SMTP que vale (vazia = `resend`)',
    esquema: z.enum(PROVEDORES_DO_SMTP),
  },
  SMTP_HOST_GOOGLE: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: '`smtp-relay.gmail.com` (relay ligado no Admin Console, ~10 mil por dia) ou `smtp.gmail.com` (~2 mil)',
    esquema: z.enum(HOSTS_SMTP_DO_GOOGLE),
  },
  SMTP_USER_GOOGLE: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: 'e-mail da conta do Google Workspace que envia',
    esquema: z.string().regex(/^[^\s@<>"',;]{1,64}@[A-Za-z0-9.-]{1,253}$/),
  },
  SMTP_PASS_GOOGLE: {
    fase: 9,
    origem: 'responsavel',
    secreta: true,
    formato: 'senha de app do Google: 16 letras minúsculas, sem os espaços (nunca a senha da conta)',
    esquema: z.string().regex(/^[a-z]{16}$/),
  },
  SMTP_ADMIN_EMAIL_GOOGLE: {
    fase: 9,
    origem: 'responsavel',
    secreta: false,
    formato: 'e-mail do remetente (do domínio da conta do Google)',
    esquema: z.string().regex(/^[^\s@<>"',;]{1,64}@[A-Za-z0-9.-]{1,253}$/),
  },
} as const satisfies Record<string, DefinicaoVariavel>

type Definicoes = typeof DEFINICOES
export type NomeVariavel = keyof Definicoes
type NomeDaFase0 = { [N in NomeVariavel]: Definicoes[N]['fase'] extends 0 ? N : never }[NomeVariavel]
/** O que `carregarEnv()` devolve: as variáveis da fase 0 (as de fases seguintes têm leitores próprios). */
export type Env = Readonly<Record<NomeDaFase0, string>>
export type FonteDeEnv = Readonly<Record<string, string | undefined>>

const NOMES = Object.keys(DEFINICOES) as NomeVariavel[]

/** Variáveis da pilha local (as mesmas da frente M e do job `integracao` do CI). */
export type NomeVariavelLocal = 'BALY_API_URL' | 'BALY_PUBLISHABLE_KEY' | 'BALY_SECRET_KEY'

/**
 * Lê `BALY_MODO`, como `modoLocal()` da CLI: vazio = projeto ligado; `local` = pilha local do CI. Qualquer outro
 * valor é recusado, para não haver modo "quase local".
 */
export function modoDoAmbiente(fonte: FonteDeEnv = process.env): ModoAmbiente {
  const valor = fonte.BALY_MODO?.trim() ?? ''
  if (valor === '') return 'ligado'
  if (valor === 'local') return 'local'
  throw new EnvInvalidoError(['BALY_MODO'], 'BALY_MODO só aceita o valor "local".')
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
  return conferir(
    fonte,
    NOMES.filter((nome) => DEFINICOES[nome].fase <= ateFase),
  )
}

function conferir(fonte: FonteDeEnv, nomes: readonly NomeVariavel[]): ConferenciaVariavel[] {
  const resultado = nomes.map((nome): ConferenciaVariavel => {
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
    // As chaves de teste da Cloudflare são públicas (estão na documentação e no código): não são vazamento.
    if (nome === 'TURNSTILE_SECRET_KEY' && TURNSTILE_SEGREDOS_DE_TESTE.includes(valor)) return []
    const partes = nome === 'APP_ENCRYPTION_KEY' ? valor.split(',').map((v) => v.replace(/^v\d+:/, '')) : [valor]
    // Trechos curtos demais casariam com texto comum e gerariam alarme falso.
    const trechos = partes.filter((trecho) => trecho.length >= 8)
    return trechos.length === 0 ? [] : [{ nome, trechos }]
  })
}

export type NomeComProblema = NomeVariavel | NomeVariavelLocal | 'BALY_MODO' | 'TURNSTILE_HOSTNAMES'

export class EnvInvalidoError extends Error {
  readonly variaveis: readonly NomeComProblema[]

  constructor(variaveis: readonly NomeComProblema[], mensagem?: string) {
    super(mensagem ?? `Variáveis ausentes ou inválidas no .env.local: ${variaveis.join(', ')}`)
    this.name = 'EnvInvalidoError'
    this.variaveis = variaveis
  }
}

/** Devolve as variáveis validadas ou lança `EnvInvalidoError` com os nomes (nunca os valores) do que falta. */
export function carregarEnv(fonte: FonteDeEnv = process.env, ateFase = 0): Env {
  if (modoDoAmbiente(fonte) === 'local') {
    const motivo = 'Este comando usa o projeto ligado do Supabase e não roda com BALY_MODO=local.'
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
 * Variáveis dos serviços, nos dois modos. Ligado: as `SUPABASE_*`, com a URL casada com o `SUPABASE_PROJECT_REF`.
 * Local (`BALY_MODO=local`, CI): as da frente M (`BALY_API_URL`, vazia = `API_LOCAL_PADRAO`, só loopback;
 * `BALY_PUBLISHABLE_KEY` e `BALY_SECRET_KEY`, as chaves padrão da pilha descartável). Nos dois, o chaveiro e o
 * pepper. Sem senha do banco nem token de gestão: serve também ao servidor do site.
 */
export function carregarEnvApi(fonte: FonteDeEnv = process.env): EnvApi {
  const modo = modoDoAmbiente(fonte)
  const nomes = modo === 'local' ? (['APP_ENCRYPTION_KEY', 'CPF_HMAC_PEPPER'] as const) : NOMES_DA_API
  const comProblema: NomeComProblema[] = conferir(fonte, nomes)
    .filter((v) => v.estado !== 'ok')
    .map((v) => v.nome)
  const cripto = { APP_ENCRYPTION_KEY: fonte.APP_ENCRYPTION_KEY ?? '', CPF_HMAC_PEPPER: fonte.CPF_HMAC_PEPPER ?? '' }

  if (modo === 'ligado') {
    if (comProblema.length > 0) throw new EnvInvalidoError(comProblema)
    return {
      modo,
      ref: fonte.SUPABASE_PROJECT_REF ?? '',
      SUPABASE_URL: fonte.SUPABASE_URL ?? '',
      SUPABASE_PUBLISHABLE_KEY: fonte.SUPABASE_PUBLISHABLE_KEY ?? '',
      SUPABASE_SECRET_KEY: fonte.SUPABASE_SECRET_KEY ?? '',
      ...cripto,
    }
  }

  const indicada = fonte.BALY_API_URL?.trim() ?? ''
  const url = (indicada === '' ? API_LOCAL_PADRAO : indicada).replace(/\/+$/, '')
  const publicavel = fonte.BALY_PUBLISHABLE_KEY?.trim() ?? ''
  const secreta = fonte.BALY_SECRET_KEY?.trim() ?? ''
  if (!ehUrlDeLoopback(url)) comProblema.push('BALY_API_URL')
  if (!/^\S+$/.test(publicavel)) comProblema.push('BALY_PUBLISHABLE_KEY')
  if (!/^\S+$/.test(secreta)) comProblema.push('BALY_SECRET_KEY')
  if (comProblema.length > 0) throw new EnvInvalidoError(comProblema)
  return {
    modo,
    ref: null,
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: publicavel,
    SUPABASE_SECRET_KEY: secreta,
    ...cripto,
  }
}

/** Segredo do Turnstile, lido só por quem o valida. Lança `EnvInvalidoError` com o nome, nunca com o valor. */
export function lerSegredoTurnstile(fonte: FonteDeEnv = process.env): string {
  const [conferencia] = conferir(fonte, ['TURNSTILE_SECRET_KEY'])
  if (conferencia?.estado !== 'ok') throw new EnvInvalidoError(['TURNSTILE_SECRET_KEY'])
  return fonte.TURNSTILE_SECRET_KEY ?? ''
}

/** Um nome de host DNS (ou `localhost`), em minúsculas: sem esquema, porta, caminho nem curinga. */
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

/**
 * Hosts do site aceitos no token do Turnstile (P-034), opcional: `TURNSTILE_HOSTNAMES=vaidebaly.com.br,www.…`. Vazia,
 * a conferência fica desligada (dev e CI usam o segredo de teste, que não traz o host do site). Lança
 * `EnvInvalidoError` com o nome, nunca com o valor.
 */
export function lerHostnamesTurnstile(fonte: FonteDeEnv = process.env): readonly string[] {
  const valor = fonte.TURNSTILE_HOSTNAMES?.trim() ?? ''
  if (valor === '') return []
  const hosts = valor.split(',').map((host) => host.trim().toLowerCase())
  if (!hosts.every((host) => HOSTNAME.test(host))) throw new EnvInvalidoError(['TURNSTILE_HOSTNAMES'])
  return hosts
}

/** Chave dos sinais e contadores, lida só por quem a usa. Lança `EnvInvalidoError` com o nome, nunca com o valor. */
export function lerChaveSinais(fonte: FonteDeEnv = process.env): string {
  const [conferencia] = conferir(fonte, ['SIGNALS_HMAC_KEY'])
  if (conferencia?.estado !== 'ok') throw new EnvInvalidoError(['SIGNALS_HMAC_KEY'])
  return fonte.SIGNALS_HMAC_KEY ?? ''
}

/**
 * SMTP do e-mail (o mesmo do Auth, `supabase/config.toml`): porta 587 com STARTTLS obrigatório. Desde 09/11, dois
 * serviços: o Google Workspace da Baly (principal) e a Resend (reserva), escolhidos por `SMTP_PROVEDOR`.
 */
export const SMTP_HOST_RESEND = 'smtp.resend.com'
export const SMTP_PORTA = 587
export type ProvedorDoSmtp = (typeof PROVEDORES_DO_SMTP)[number]

export interface ConfigSmtp {
  readonly provedor: ProvedorDoSmtp
  readonly host: string
  readonly porta: number
  readonly usuario: string
  readonly senha: string
  readonly remetente: string
  readonly remetenteNome: string
}

export type LeituraSmtp =
  | { readonly estado: 'ausente' }
  | { readonly estado: 'invalido'; readonly variaveis: readonly NomeVariavel[] }
  | { readonly estado: 'ok'; readonly config: ConfigSmtp }

/** As variáveis de cada serviço; o nome do remetente é comum aos dois. */
const NOMES_DO_SMTP = {
  resend: ['SMTP_USER', 'SMTP_PASS', 'SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME'],
  google: ['SMTP_HOST_GOOGLE', 'SMTP_USER_GOOGLE', 'SMTP_PASS_GOOGLE', 'SMTP_ADMIN_EMAIL_GOOGLE', 'SMTP_SENDER_NAME'],
} as const satisfies Record<ProvedorDoSmtp, readonly NomeVariavel[]>

export type EscolhaDoSmtp =
  { readonly ok: true; readonly provedor: ProvedorDoSmtp; readonly explicita: boolean } | { readonly ok: false }

/**
 * O serviço escolhido em `SMTP_PROVEDOR` (09/11). Vazia = a Resend, como antes da escolha existir. Preenchida, só o
 * valor exato (`google` ou `resend`): o workflow compara assim, e um espaço ou maiúscula mudaria o serviço sem aviso.
 */
export function lerProvedorDoSmtp(fonte: FonteDeEnv = process.env): EscolhaDoSmtp {
  const valor = fonte.SMTP_PROVEDOR ?? ''
  if (valor.trim() === '') return { ok: true, provedor: 'resend', explicita: false }
  const provedor = PROVEDORES_DO_SMTP.find((p) => p === valor)
  return provedor === undefined ? { ok: false } : { ok: true, provedor, explicita: true }
}

/**
 * SMTP do e-mail do resgate (resgate_confirmado), lido pelo job do servidor e conferido pelo workflow de produção.
 * Sem `SMTP_PROVEDOR` e sem nenhuma da Resend → `ausente` (dev e testes: o job não envia e não mexe na fila); alguma do
 * serviço escolhido faltando ou fora do formato → `invalido`, com os nomes (nunca os valores). Com o serviço escolhido
 * por extenso, as dele são obrigatórias.
 */
export function lerConfigSmtp(fonte: FonteDeEnv = process.env): LeituraSmtp {
  const escolha = lerProvedorDoSmtp(fonte)
  if (!escolha.ok) return { estado: 'invalido', variaveis: ['SMTP_PROVEDOR'] }
  const conferencia = conferir(fonte, NOMES_DO_SMTP[escolha.provedor])
  if (!escolha.explicita && conferencia.every((v) => v.estado === 'em_branco')) return { estado: 'ausente' }
  const comProblema = conferencia.filter((v) => v.estado !== 'ok').map((v) => v.nome)
  if (comProblema.length > 0) return { estado: 'invalido', variaveis: comProblema }
  const google = escolha.provedor === 'google'
  return {
    estado: 'ok',
    config: {
      provedor: escolha.provedor,
      host: google ? (fonte.SMTP_HOST_GOOGLE ?? '') : SMTP_HOST_RESEND,
      porta: SMTP_PORTA,
      usuario: (google ? fonte.SMTP_USER_GOOGLE : fonte.SMTP_USER) ?? '',
      senha: (google ? fonte.SMTP_PASS_GOOGLE : fonte.SMTP_PASS) ?? '',
      remetente: (google ? fonte.SMTP_ADMIN_EMAIL_GOOGLE : fonte.SMTP_ADMIN_EMAIL) ?? '',
      remetenteNome: fonte.SMTP_SENDER_NAME ?? '',
    },
  }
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
