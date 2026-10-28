/**
 * Conferências do servidor local do front de aceite (provisório, só no dev): Host, Origin, token, CEP, cabeçalhos e
 * os filtros da saída. Funções puras, testadas em `seguranca.test.ts`.
 */
import { timingSafeEqual } from 'node:crypto'

/** Só estes nomes, sempre com a porta: um Host diferente é sinal de DNS rebinding. */
const HOSTS_LOCAIS = ['127.0.0.1', 'localhost'] as const

/** `127.0.0.1:<porta>` ou `localhost:<porta>`, exatamente. */
export function hostPermitido(host: string | undefined, porta: number): boolean {
  return host !== undefined && HOSTS_LOCAIS.some((nome) => host === `${nome}:${String(porta)}`)
}

/** `http://127.0.0.1:<porta>` ou `http://localhost:<porta>`, exatamente (a página só existe ali). */
export function origemPermitida(origem: string | undefined, porta: number): boolean {
  return origem !== undefined && HOSTS_LOCAIS.some((nome) => origem === `http://${nome}:${String(porta)}`)
}

/** Compara o token do cabeçalho com o desta execução do servidor, em tempo constante. */
export function tokenConfere(recebido: string | readonly string[] | undefined, esperado: string): boolean {
  if (typeof recebido !== 'string' || recebido === '' || esperado === '') return false
  const a = Buffer.from(recebido, 'utf8')
  const b = Buffer.from(esperado, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** A única entrada livre do front: 8 dígitos, com ou sem hífen. Devolve só os dígitos, ou nulo. */
export function normalizarCep(valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^\d{5}-?\d{3}$/.test(valor)) return null
  return valor.replace('-', '')
}

// ── Filtros da saída ─────────────────────────────────────────────────────────────────────────────────────────────

const REMOVIDO = '[removido]'

/**
 * O que nunca pode chegar ao navegador, mesmo que a CLI escorregue: JWT, chaves do Supabase (`sb_secret_`,
 * `sb_publishable_`, `sbp_`), segredo do TOTP, URL assinada ou com `token=`, caminho do Windows, CPF completo.
 */
const SEMPRE: readonly (readonly [RegExp, string])[] = [
  [/eyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*){0,2}/g, REMOVIDO],
  [/\bsb[a-z]?_[A-Za-z0-9_-]+/g, REMOVIDO],
  [/otpauth:\/\/\S*/gi, REMOVIDO],
  [/\bsecret=[A-Za-z0-9]+/gi, REMOVIDO],
  [/https?:\/\/\S*(?:token=|\/sign\/)\S*/gi, REMOVIDO],
  // A letra do disco não pode vir colada em outra (o `s:/` de `https://` não é caminho).
  [/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|]*/g, '[caminho]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, REMOVIDO],
  [/\b\d{11}\b/g, REMOVIDO],
]

/** Só na saída de erro (texto livre): sequências longas com cara de chave (base64, hex). */
const SO_NO_ERRO: readonly (readonly [RegExp, string])[] = [[/[A-Za-z0-9+/=_]{32,}/g, REMOVIDO]]

const LINHAS_MAXIMAS = 30
const LARGURA_MAXIMA = 200

function substituir(
  texto: string,
  regras: readonly (readonly [RegExp, string])[],
  literais: readonly string[],
): string {
  let limpo = texto
  for (const literal of literais) if (literal !== '') limpo = limpo.split(literal).join('[caminho]')
  for (const [padrao, troca] of regras) limpo = limpo.replace(padrao, troca)
  return limpo
}

/**
 * A saída de erro da CLI nunca vai inteira: no máximo 30 linhas de até 200 caracteres, sem nada com cara de token,
 * chave, CPF ou caminho (e sem os `literais`, como o caminho do arquivo de ambiente).
 */
export function filtrarSaidaDeErro(texto: string, literais: readonly string[] = []): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .slice(0, LINHAS_MAXIMAS)
    .map((linha) => {
      const limpa = substituir(linha, [...SEMPRE, ...SO_NO_ERRO], literais)
      return limpa.length > LARGURA_MAXIMA ? `${limpa.slice(0, LARGURA_MAXIMA)}…` : limpa
    })
    .join('\n')
    .trimEnd()
}

/**
 * Segunda barreira sobre o JSON da CLI (que já sai mascarado): troca, em todo texto, o que tiver cara de token, chave,
 * caminho ou CPF completo. Números, booleanos e a estrutura ficam como estão.
 */
export function limparJson(valor: unknown, literais: readonly string[] = []): unknown {
  if (typeof valor === 'string') return substituir(valor, SEMPRE, literais)
  if (Array.isArray(valor)) return valor.map((item) => limparJson(item, literais))
  if (typeof valor === 'object' && valor !== null) {
    return Object.fromEntries(Object.entries(valor).map(([chave, v]) => [chave, limparJson(v, literais)]))
  }
  return valor
}

// ── Cabeçalhos ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Em toda resposta. Sem inline: o JavaScript e o CSS da página vêm de arquivos. */
export const CABECALHOS_DE_SEGURANCA: Readonly<Record<string, string>> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
}
