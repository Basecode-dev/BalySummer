/**
 * Cabeçalhos de segurança do site (arquitetura do apps/web §4; skill seguranca-web §8). Módulo puro, sem segredo e
 * sem `server-only`: o `next.config.ts` (CSP fixa das páginas públicas e cabeçalhos globais) e a borda
 * (`lib/servicos/borda.ts`, CSP com nonce de `/app` e `/admin`) montam tudo daqui, para as duas políticas não
 * divergirem.
 */

export interface AmbienteDaCsp {
  /** `next dev`: o React usa `eval` para reconstruir pilhas de erro do servidor (só no desenvolvimento). */
  readonly desenvolvimento: boolean
  /** Na Vercel (HTTPS): `upgrade-insecure-requests`. Fora dela (http://localhost), a diretiva quebraria o site. */
  readonly naVercel: boolean
}

export const TURNSTILE = 'https://challenges.cloudflare.com'

function montar(diretivas: readonly (readonly [string, ...string[]] | false)[]): string {
  return diretivas
    .filter((d) => d !== false)
    .map((d) => d.join(' '))
    .join('; ')
}

export interface OpcoesDaCspPublica extends AmbienteDaCsp {
  /**
   * Origem do Supabase (`https://<ref>.supabase.co`), só em `img-src`: a foto dos brindes vem do bucket público
   * `premios` (brindes_especificacao). `null` ou ausente = imagens só do próprio site.
   */
  readonly origemSupabase?: string | null
}

/**
 * CSP das páginas públicas estáticas (site, cadastro, entrar): fixa no `next.config.ts`, porque o nonce obriga
 * renderização dinâmica. `'unsafe-inline'` só em `script-src` (o RSC estático do Next injeta scripts inline); nenhuma
 * dessas páginas mostra conteúdo de usuário. O resto, estrito: o Supabase entra só em `img-src` (foto dos brindes),
 * nunca em `connect-src` (a página pública não chama a API do navegador).
 */
export function cspPublica(amb: OpcoesDaCspPublica): string {
  const supabase = amb.origemSupabase === undefined || amb.origemSupabase === null ? [] : [amb.origemSupabase]
  return montar([
    ['default-src', "'self'"],
    ['script-src', "'self'", "'unsafe-inline'", ...(amb.desenvolvimento ? ["'unsafe-eval'"] : []), TURNSTILE],
    ['style-src', "'self'", "'unsafe-inline'"],
    ['img-src', "'self'", 'data:', 'blob:', ...supabase],
    ['font-src', "'self'"],
    ['connect-src', "'self'"],
    ['frame-src', TURNSTILE],
    ['frame-ancestors', "'none'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'self'"],
    amb.naVercel && ['upgrade-insecure-requests'],
  ])
}

export interface OpcoesDaCspComNonce extends AmbienteDaCsp {
  readonly nonce: string
  /** Origem do Supabase (`https://<ref>.supabase.co`): PUT da foto e foto da moderação. `null` = só o próprio site. */
  readonly origemSupabase: string | null
  /** Leitor de QR em WebAssembly (`barcode-detector`): só nas rotas do cupom e do cupom aberto na moderação. */
  readonly wasm: boolean
}

/** Só letras, números, `+`, `/`, `-`, `_` e `=`: um nonce assim não fecha a diretiva nem injeta outra. */
const NONCE_SEGURO = /^[A-Za-z0-9+/_=-]{16,128}$/

/**
 * CSP de `/app` e `/admin` (dinâmicas): nonce por requisição + `'strict-dynamic'`, sem `'unsafe-inline'` em script.
 * O host do Turnstile fica para navegadores sem CSP 3 (com `'strict-dynamic'`, os outros o ignoram).
 */
export function cspComNonce(o: OpcoesDaCspComNonce): string {
  if (!NONCE_SEGURO.test(o.nonce)) throw new Error('nonce_invalido')
  const supabase = o.origemSupabase === null ? [] : [o.origemSupabase]
  return montar([
    ['default-src', "'self'"],
    [
      'script-src',
      "'self'",
      `'nonce-${o.nonce}'`,
      "'strict-dynamic'",
      ...(o.wasm ? ["'wasm-unsafe-eval'"] : []),
      ...(o.desenvolvimento ? ["'unsafe-eval'"] : []),
      TURNSTILE,
    ],
    ['style-src', "'self'", "'unsafe-inline'"],
    ['img-src', "'self'", 'data:', 'blob:', ...supabase],
    ['font-src', "'self'"],
    ['connect-src', "'self'", ...supabase],
    ['frame-src', TURNSTILE],
    ['frame-ancestors', "'none'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'self'"],
    o.naVercel && ['upgrade-insecure-requests'],
  ])
}

/** Arquivos de `public/img` abertos direto (um SVG, por exemplo): nada roda, nada carrega de fora. */
export const CSP_DAS_IMAGENS = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

/**
 * Origem do Supabase aceita na CSP: `https://<ref>.supabase.co` ou, na pilha local do CI, um endereço de loopback.
 * Qualquer outra coisa (vazio, caminho, aspas, ponto e vírgula) vira `null`: a CSP fica só com o próprio site.
 */
export function origemSupabaseDaCsp(url: string | undefined): string | null {
  const valor = url?.trim() ?? ''
  if (/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(valor)) return valor
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(valor)) return valor
  return null
}

export interface AmbienteDoSupabase {
  /** `SUPABASE_URL` do núcleo (no modo local, a `BALY_API_URL`). */
  readonly url: string | undefined
  /** `BALY_MODO=local`: a pilha local do CI, o único lugar em que o Supabase fica em loopback. */
  readonly local: boolean
  readonly naVercel: boolean
}

/**
 * **A** origem do Supabase do projeto, a mesma para a CSP (`connect-src`, `img-src`) e para o envio da foto (a página
 * do cupom a passa ao cliente, que só faz o PUT nessa origem). HTTPS sempre; loopback (`http://127.0.0.1:…`) só na
 * pilha local e nunca na Vercel. Fora disso, `null`: a CSP fica só com o próprio site e a foto não sai (falha fechado).
 */
export function origemSupabasePermitida(amb: AmbienteDoSupabase): string | null {
  const origem = origemSupabaseDaCsp(amb.url)
  if (origem === null || origem.startsWith('https://')) return origem
  return amb.local && !amb.naVercel ? origem : null
}

/** O gateway da pilha local da Supabase CLI quando `BALY_API_URL` vem vazia (o mesmo `API_LOCAL_PADRAO` do núcleo). */
const API_LOCAL = 'http://127.0.0.1:54321'

/**
 * A mesma origem de `origemSupabasePermitida`, lida das variáveis do processo, para o `next.config.ts` (que roda antes
 * do núcleo e não deve carregar o ambiente inteiro): `SUPABASE_URL` no projeto ligado; `BALY_API_URL` (ou o loopback
 * padrão) com `BALY_MODO=local`. Nunca lê segredo.
 */
export function origemSupabaseDoProcesso(env: Readonly<Record<string, string | undefined>>): string | null {
  const local = env.BALY_MODO?.trim() === 'local'
  const apiLocal = env.BALY_API_URL?.trim()
  const url = local ? (apiLocal === undefined || apiLocal === '' ? API_LOCAL : apiLocal) : env.SUPABASE_URL
  return origemSupabasePermitida({ url, local, naVercel: env.VERCEL === '1' })
}

export interface Cabecalho {
  readonly key: string
  readonly value: string
}

/** Em todas as respostas. */
export const CABECALHOS_GLOBAIS: readonly Cabecalho[] = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
]

/** Área logada e painel: fora dos buscadores e sem cache (dados pessoais). */
export const CABECALHOS_PRIVADOS: readonly Cabecalho[] = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'private, no-store' },
]

/** Painel: nem a origem vai no `Referer` (a URL do painel não sai para lugar nenhum). */
export const CABECALHOS_DO_PAINEL: readonly Cabecalho[] = [{ key: 'Referrer-Policy', value: 'no-referrer' }]
