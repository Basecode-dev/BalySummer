// Geradores de chaves e de textos de QR SINTÉTICOS, para testes, a CLI (personas e roteiros) e os ataques da frente M.
// Só dados inventados: CNPJ gerado com DV, endereço de QR em `.test` (domínio reservado para testes), nenhum CPF.
// Sem API do Node: os mesmos geradores servem aos testes das telas.
import { dvModulo11, hojeEmSaoPaulo } from './chave.ts'
import type { VersaoQr } from './qr.ts'

/** Fonte de números em [0, 1). Padrão: `Math.random` (basta para dados de teste; não é segurança). */
export type Sorteio = () => number

/** Endereço padrão dos QR gerados: domínio `.test`, que nunca resolve para um site real. */
export const ENDERECO_QR_SINTETICO = 'https://nfce.sefaz.exemplo.test/qrcode'

const ALFANUMERICOS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Sequência reprodutível (mulberry32) para testes determinísticos. */
export function sorteioComSemente(semente: number): Sorteio {
  let estado = semente >>> 0
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0
    let t = estado
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function caracteres(quantidade: number, alfabeto: string, sorteio: Sorteio): string {
  let texto = ''
  for (let i = 0; i < quantidade; i++) texto += alfabeto.charAt(Math.floor(sorteio() * alfabeto.length))
  return texto
}

function exigir(valor: string, formato: RegExp, nome: string): string {
  if (!formato.test(valor)) throw new TypeError(`${nome} fora do formato ${String(formato)}`)
  return valor
}

/** Base de 12 caracteres (`0-9A-Z`) → CNPJ com os 2 DVs (módulo 11, ASCII − 48). */
export function completarCnpj(base12: string): string {
  exigir(base12, /^[0-9A-Z]{12}$/, 'base do CNPJ')
  const dv1 = dvModulo11(base12)
  return `${base12}${dv1}${dvModulo11(base12 + String(dv1))}`
}

export interface OpcoesCnpj {
  /** Padrão `true`: pelo menos uma letra na base (o caso novo da NT 2026.004). */
  readonly alfanumerico?: boolean
  readonly sorteio?: Sorteio
}

/** CNPJ sintético com DV correto; nunca 14 caracteres iguais. */
export function gerarCnpj(opcoes: OpcoesCnpj = {}): string {
  const sorteio = opcoes.sorteio ?? Math.random
  const alfanumerico = opcoes.alfanumerico ?? true
  for (;;) {
    const base = caracteres(12, alfanumerico ? ALFANUMERICOS : '0123456789', sorteio)
    if (alfanumerico && !/[A-Z]/.test(base)) continue
    const cnpj = completarCnpj(base)
    if (!/^(.)\1{13}$/.test(cnpj)) return cnpj
  }
}

/** 43 primeiros caracteres → chave com o DV. Não confere as demais regras (serve também para chaves inválidas). */
export function completarChave(base43: string): string {
  exigir(base43, /^[0-9]{6}[0-9A-Z]{12}[0-9]{25}$/, 'base da chave')
  return base43 + String(dvModulo11(base43))
}

/**
 * Campos da chave, cada um com o tamanho da S-03. Valores inválidos de propósito (UF 99, tpEmis 2, número zero, CNPJ
 * com DV errado…) são aceitos, para montar vetores e ataques: o DV da chave sai sempre certo.
 */
export interface OpcoesChave {
  /** Padrão `35` (SP). */
  readonly codigoUf?: string
  /** Padrão: mês corrente de São Paulo, que nunca é futuro. */
  readonly aamm?: string
  /** Padrão: `gerarCnpj()` (alfanumérico). */
  readonly cnpj?: string
  /** Padrão `65`. */
  readonly modelo?: string
  /** Padrão `001`. */
  readonly serie?: string
  /** Padrão: sorteado de 1 a 999.999.999. */
  readonly numero?: string
  /** Padrão `1`. */
  readonly tpEmis?: string
  /** Padrão: 8 dígitos sorteados. */
  readonly codigo?: string
  readonly sorteio?: Sorteio
}

/** Chave sintética. Sem opções, é válida para uma campanha que inclua o mês corrente. */
export function gerarChave(opcoes: OpcoesChave = {}): string {
  const sorteio = opcoes.sorteio ?? Math.random
  const hoje = hojeEmSaoPaulo()
  const numeroSorteado = String(1 + Math.floor(sorteio() * 999_999_999)).padStart(9, '0')
  const campos = [
    exigir(opcoes.codigoUf ?? '35', /^[0-9]{2}$/, 'codigoUf'),
    exigir(opcoes.aamm ?? hoje.slice(2, 4) + hoje.slice(5, 7), /^[0-9]{4}$/, 'aamm'),
    exigir(opcoes.cnpj ?? gerarCnpj({ sorteio }), /^[0-9A-Z]{12}[0-9]{2}$/, 'cnpj'),
    exigir(opcoes.modelo ?? '65', /^[0-9]{2}$/, 'modelo'),
    exigir(opcoes.serie ?? '001', /^[0-9]{3}$/, 'serie'),
    exigir(opcoes.numero ?? numeroSorteado, /^[0-9]{9}$/, 'numero'),
    exigir(opcoes.tpEmis ?? '1', /^[0-9]$/, 'tpEmis'),
    exigir(opcoes.codigo ?? caracteres(8, '0123456789', sorteio), /^[0-9]{8}$/, 'codigo'),
  ]
  return completarChave(campos.join(''))
}

export interface OpcoesQr {
  /** Padrão 1 (produção); 2 = homologação. */
  readonly ambiente?: 1 | 2
  /** v2 e v3: layout de contingência offline (dia, valor e assinatura). A v1 não muda. */
  readonly contingencia?: boolean
  /** Padrão `ENDERECO_QR_SINTETICO`; outro endereço serve aos ataques de host falso. */
  readonly endereco?: string
}

// Valores fixos e inventados para os campos que o leitor descarta.
const HASH_SINTETICO = '0123456789ABCDEF0123456789ABCDEF01234567'
const DIGVAL_SINTETICO = '6a4b6c6d6e6f70717273747576777879'
const ASSINATURA_SINTETICA = 'ab'.repeat(128)

/** Texto do QR da chave no formato da versão pedida (manuais da NFC-e; v3 da NT 2025.001). */
export function gerarQr(versao: VersaoQr, chave: string, opcoes: OpcoesQr = {}): string {
  const endereco = opcoes.endereco ?? ENDERECO_QR_SINTETICO
  const amb = String(opcoes.ambiente ?? 1)
  const contingencia = opcoes.contingencia ?? false
  if (versao === 1) {
    const dhEmi = Array.from('2026-11-10T10:00:00-03:00', (c) => c.charCodeAt(0).toString(16)).join('')
    return `${endereco}?chNFe=${chave}&nVersao=100&tpAmb=${amb}&dhEmi=${dhEmi}&vNF=12.50&vICMS=0.00&digVal=${DIGVAL_SINTETICO}&cIdToken=000001&cHashQRCode=${HASH_SINTETICO}`
  }
  if (versao === 2) {
    const resto = contingencia ? `10|12.50|${DIGVAL_SINTETICO}|1|${HASH_SINTETICO}` : `1|${HASH_SINTETICO}`
    return `${endereco}?p=${chave}|2|${amb}|${resto}`
  }
  return contingencia
    ? `${endereco}?p=${chave}|3|${amb}|10|12.50|||${ASSINATURA_SINTETICA}`
    : `${endereco}?p=${chave}|3|${amb}`
}
