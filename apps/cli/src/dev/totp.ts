/**
 * TOTP **só das contas de teste da equipe** (S-02; DECISOES-DIA-0 §4.3): RFC 6238 (HOTP da RFC 4226) com
 * `node:crypto`, sem pacote. O segredo vem do `mfa.enroll` direto para o cofre (arquivo ao lado da sessão da persona,
 * fora do repositório) e nunca é impresso. O relógio desta máquina pode estar atrasado (~2 min no Dia 0, e o Auth
 * tolera ±30 s): o código é gerado na hora do servidor, medida pelo cabeçalho `Date` do Auth.
 */
import { createHmac } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EnvApi } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'

export interface OpcoesTotp {
  readonly digitos?: number
  readonly passo_s?: number
  readonly algoritmo?: 'sha1' | 'sha256' | 'sha512'
}

/** O código no instante `instanteMs` (ms desde a época). Padrão do Auth: SHA-1, 6 dígitos, passo de 30 s. */
export function codigoTotp(chave: Buffer, instanteMs: number, opcoes: OpcoesTotp = {}): string {
  const digitos = opcoes.digitos ?? 6
  const contador = Math.floor(instanteMs / 1000 / (opcoes.passo_s ?? 30))
  const mensagem = Buffer.alloc(8)
  mensagem.writeBigUInt64BE(BigInt(contador))
  const resumo = createHmac(opcoes.algoritmo ?? 'sha1', chave)
    .update(mensagem)
    .digest()
  const deslocamento = (resumo.at(-1) ?? 0) & 0x0f
  const numero = (resumo.readUInt32BE(deslocamento) & 0x7fffffff) % 10 ** digitos
  return String(numero).padStart(digitos, '0')
}

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Base32 da RFC 4648 (o formato do segredo que o Auth devolve). Caractere fora do alfabeto → erro. */
export function decodificarBase32(texto: string): Buffer {
  const limpo = texto.replace(/=+$/, '').toUpperCase()
  let bits = ''
  for (const caractere of limpo) {
    const valor = ALFABETO_BASE32.indexOf(caractere)
    if (valor < 0) throw new ErroDeUso('Segredo TOTP em formato inesperado (base32).')
    bits += valor.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

export function codigoTotpDoSegredo(segredoBase32: string, instanteMs: number): string {
  return codigoTotp(decodificarBase32(segredoBase32), instanteMs)
}

/** Acima disto, o relógio está errado demais para compensar com segurança: sincronize (P-010). */
const DESVIO_MAXIMO_MS = 10 * 60_000
const SINCRONIZE =
  'Sincronize o relógio do Windows (Configurações → Hora e idioma → Data e hora → "Sincronizar agora") e rode de novo.'

/**
 * Diferença entre a hora do servidor e a desta máquina (ms; positivo = a máquina está atrasada), pelo cabeçalho
 * `Date` de uma resposta qualquer do Auth (o status não importa), no meio da ida e volta. O cabeçalho tem resolução de
 * 1 s: o erro fica bem dentro da tolerância de ±30 s do Auth.
 */
export async function medirDesvioDoRelogio(
  env: Pick<EnvApi, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>,
  buscar: typeof fetch = fetch,
): Promise<number> {
  const ida = Date.now()
  let data: string | null
  try {
    const resposta = await buscar(`${env.SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    })
    data = resposta.headers.get('date')
  } catch {
    throw new ErroDeUso(`Não deu para ler a hora do servidor para conferir o relógio. ${SINCRONIZE}`)
  }
  const volta = Date.now()
  const servidor = Date.parse(data ?? '')
  if (!Number.isFinite(servidor)) {
    throw new ErroDeUso(`O servidor não informou a hora; o relógio não pôde ser conferido. ${SINCRONIZE}`)
  }
  // O cabeçalho trunca para o segundo: +500 ms é o meio do segundo informado.
  const desvio = servidor + 500 - (ida + volta) / 2
  if (Math.abs(desvio) > DESVIO_MAXIMO_MS) {
    throw new ErroDeUso(
      `O relógio desta máquina difere ${String(Math.round(desvio / 1000))} s do servidor: o TOTP falharia. ${SINCRONIZE}`,
    )
  }
  return desvio
}

/** Nos últimos 3 s do passo, quanto esperar para gerar o código do passo seguinte (o anterior venceria no caminho). */
export function esperaAteOProximoPasso(instanteMs: number, passo_s = 30): number {
  const passoMs = passo_s * 1000
  const resto = passoMs - (instanteMs % passoMs)
  return resto <= 3000 ? resto : 0
}

// ── Cofre (arquivo ao lado da sessão da persona; só contas de teste) ─────────────────────────────────────────────

const ROTULO = /^[a-z0-9][a-z0-9-]{0,40}$/

export interface SegredoGuardado {
  readonly user_id: string
  readonly fator_id: string
  readonly segredo: string
}

function arquivoDoCofre(pasta: string, rotulo: string): string {
  if (!ROTULO.test(rotulo)) throw new ErroDeUso('--sessao aceita só letras minúsculas, números e hífen.')
  return join(pasta, `${rotulo}.totp.json`)
}

export function gravarSegredoTotp(pasta: string, rotulo: string, guardado: SegredoGuardado): void {
  const arquivo = arquivoDoCofre(pasta, rotulo)
  decodificarBase32(guardado.segredo)
  mkdirSync(pasta, { recursive: true, mode: 0o700 })
  const conteudo = { versao: 1, ...guardado, gravado_em: new Date().toISOString() }
  writeFileSync(arquivo, `${JSON.stringify(conteudo, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
}

/** O segredo da persona, se for desta conta (o arquivo de outra conta com o mesmo rótulo não serve). */
export function lerSegredoTotp(pasta: string, rotulo: string, userId: string): SegredoGuardado | null {
  let bruto: unknown
  try {
    bruto = JSON.parse(readFileSync(arquivoDoCofre(pasta, rotulo), 'utf8'))
  } catch (erro) {
    if (erro instanceof ErroDeUso) throw erro
    return null
  }
  if (typeof bruto !== 'object' || bruto === null) return null
  const { user_id, fator_id, segredo } = bruto as Record<string, unknown>
  if (typeof user_id !== 'string' || typeof fator_id !== 'string' || typeof segredo !== 'string') return null
  return user_id === userId ? { user_id, fator_id, segredo } : null
}
