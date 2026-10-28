/**
 * Conferências do servidor local do app provisório (só no dev): Host, Origin, token, cabeçalhos e a última barreira
 * da saída. Funções puras, testadas em `seguranca.test.ts`. Mesmo desenho do front de aceite (`apps/aceite`), copiado
 * para o app ficar inteiro nesta pasta (os dois são descartáveis, P-169).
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

// ── Última barreira da saída ─────────────────────────────────────────────────────────────────────────────────────

const REMOVIDO = '[removido]'

/**
 * O que nunca pode chegar ao navegador, mesmo que um serviço escorregue: JWT (sessão), chaves do Supabase, segredo ou
 * QR do TOTP, URL assinada (upload ou leitura da foto), CPF completo. Os serviços já devolvem tudo mascarado e o app
 * tira `sessao`, `token_cadastro` e `qr_svg` antes; isto é a segunda barreira.
 */
const PADROES: readonly (readonly [RegExp, string])[] = [
  [/eyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*){0,2}/g, REMOVIDO],
  [/\bsb[a-z]?_[A-Za-z0-9_-]+/g, REMOVIDO],
  [/otpauth:\/\/\S*/gi, REMOVIDO],
  [/\bsecret=[A-Za-z0-9]+/gi, REMOVIDO],
  [/https?:\/\/\S*(?:token=|\/sign\/)\S*/gi, REMOVIDO],
  [/<svg[\s\S]*?<\/svg>/gi, REMOVIDO],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, REMOVIDO],
  [/\b\d{11}\b/g, REMOVIDO],
]

/** Campos que só servem ao servidor do app: nunca vão ao navegador, em nenhum nível. */
const CAMPOS_DO_SERVIDOR = new Set(['sessao', 'token_cadastro', 'qr_svg', 'url', 'url_upload', 'senha'])

/**
 * Limpa o que vai ao navegador: tira os campos do servidor (em qualquer nível, exceto `url` da página oficial, que é o
 * endereço público da consulta da nota) e troca, em todo texto, o que tiver cara de token, chave, URL assinada ou CPF.
 */
export function limparSaida(valor: unknown, caminho: readonly string[] = []): unknown {
  if (typeof valor === 'string') return PADROES.reduce((texto, [padrao, troca]) => texto.replace(padrao, troca), valor)
  if (Array.isArray(valor)) return valor.map((item) => limparSaida(item, caminho))
  if (typeof valor === 'object' && valor !== null) {
    const pai = caminho.at(-1)
    return Object.fromEntries(
      Object.entries(valor)
        .filter(([chave]) => !CAMPOS_DO_SERVIDOR.has(chave) || (chave === 'url' && pai === 'pagina'))
        .map(([chave, v]) => [chave, limparSaida(v, [...caminho, chave])]),
    )
  }
  return valor
}

// ── Cabeçalhos ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Em toda resposta. Sem inline: o JavaScript e o CSS vêm de arquivos. `img-src blob:` só para a foto do cupom, que a
 * página busca pela API (com o token) e mostra por um endereço `blob:` local; a URL assinada fica no servidor.
 */
export const CABECALHOS_DE_SEGURANCA: Readonly<Record<string, string>> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob:",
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
