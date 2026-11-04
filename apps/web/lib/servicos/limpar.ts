import 'server-only'

/**
 * Segunda barreira antes de qualquer resposta ao cliente (arquitetura do apps/web §1): tira sessão, tokens e JWT de
 * qualquer profundidade. A primeira barreira é a ação, que grava a sessão em cookie e não a devolve; esta pega o
 * esquecimento. O `qr_svg` do TOTP (traz o segredo dentro do QR) também sai, menos na ação do MFA, que o pede.
 *
 *   return limpar(resposta)                         // em toda Server Action
 *   return limpar(resposta, { manter: ['qr_svg'] }) // só no `admin mfa iniciar`
 */

const SECRETAS = ['sessao', 'token_cadastro', 'access_token', 'refresh_token', 'qr_svg'] as const
export type ChaveSecreta = (typeof SECRETAS)[number]

/** O tipo sem as chaves secretas (as de `Manter` ficam), em qualquer profundidade. */
export type Limpo<T, Manter extends ChaveSecreta = never> = T extends readonly (infer U)[]
  ? Limpo<U, Manter>[]
  : T extends object
    ? { [K in keyof T as K extends Exclude<ChaveSecreta, Manter> ? never : K]: Limpo<T[K], Manter> }
    : T

/**
 * Um JWT (cabeçalho e corpo são JSON em base64url: começam com `eyJ`), sozinho ou dentro de um texto. URLs ficam
 * de fora: as assinadas do Storage (`url_upload` do cupom, `url` da foto na moderação) levam um JWT do próprio
 * Storage, de um objeto só e de vida curta, feito para o navegador usar.
 */
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/
const URL_HTTP = /^https?:\/\//
const PROFUNDIDADE_MAXIMA = 12

export interface OpcoesDeLimpar<Manter extends ChaveSecreta> {
  readonly manter?: readonly Manter[]
}

const RETIRAR = Symbol('retirar')

function limparValor(valor: unknown, retirar: ReadonlySet<string>, profundidade: number): unknown {
  if (typeof valor === 'string') return !URL_HTTP.test(valor) && JWT.test(valor) ? RETIRAR : valor
  if (valor === null || typeof valor !== 'object') return valor
  // Estrutura funda demais (ou circular) não vai ao cliente.
  if (profundidade >= PROFUNDIDADE_MAXIMA) return RETIRAR
  if (Array.isArray(valor)) {
    return valor.map((item) => limparValor(item, retirar, profundidade + 1)).filter((item) => item !== RETIRAR)
  }
  const saida: Record<string, unknown> = {}
  for (const [chave, item] of Object.entries(valor)) {
    if (retirar.has(chave)) continue
    const limpo = limparValor(item, retirar, profundidade + 1)
    if (limpo !== RETIRAR) saida[chave] = limpo
  }
  return saida
}

export function limpar<T, Manter extends ChaveSecreta = never>(
  valor: T,
  opcoes: OpcoesDeLimpar<Manter> = {},
): Limpo<T, Manter> {
  const manter: readonly string[] = opcoes.manter ?? []
  const retirar = new Set<string>(SECRETAS.filter((chave) => !manter.includes(chave)))
  const limpo = limparValor(valor, retirar, 0)
  // Só sai o que o tipo `Limpo` descreve: as chaves secretas foram tiradas acima, em qualquer profundidade.
  return (limpo === RETIRAR ? undefined : limpo) as Limpo<T, Manter>
}
