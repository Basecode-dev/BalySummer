import { z } from 'zod'
import type { Cripto } from '../cripto/index.ts'
import type { Sinais } from '../cripto/sinais.ts'
import type { Endereco } from './esquemas.ts'

/**
 * Endereço do resgate (S-07; skill lgpd-dados-pessoais §2): cifrado pelo serviço com AES-256-GCM e AAD do dono
 * (`redemptions.endereco_enc:<user_id>`: a cifra copiada para outra conta não abre) e ligado entre contas só pelo
 * HMAC de CEP + número + complemento normalizados (`SIGNALS_HMAC_KEY`, prefixo `end:v1:`). Só no servidor; o
 * endereço nunca chega cifrado do cliente e só volta ao participante como resumo mascarado.
 *
 * S-09: o endereço passa a morar no perfil (`profiles.endereco_enc`), cifrado com a mesma AAD do dono, para que o
 * banco copie a cifra para cada brinde concedido sem decifrar.
 */

/** AAD da cifra: a linha do resgate ainda não existe na hora de cifrar, então o dono é a âncora. */
export function aadDoEndereco(userId: string): string {
  return `redemptions.endereco_enc:${userId}`
}

/** Ordem fixa das chaves: a cifra não depende da ordem em que o cliente mandou os campos. */
function serializar(endereco: Endereco): string {
  const { cep, logradouro, numero, complemento, bairro, cidade, uf, referencia } = endereco
  const resto = complemento === undefined || complemento === '' ? null : complemento
  const ponto = referencia === undefined || referencia === '' ? null : referencia
  return JSON.stringify({ cep, logradouro, numero, complemento: resto, bairro, cidade, uf, referencia: ponto })
}

export function cifrarEndereco(cripto: Cripto, userId: string, endereco: Endereco): string {
  return cripto.cifrar(serializar(endereco), aadDoEndereco(userId))
}

const DECIFRADO = z.strictObject({
  cep: z.string(),
  logradouro: z.string(),
  numero: z.string(),
  complemento: z.string().nullable(),
  bairro: z.string(),
  cidade: z.string(),
  uf: z.string(),
  /** 10/11: o endereço cifrado antes dele não tem a chave. */
  referencia: z.string().nullable().default(null),
})
export type EnderecoDecifrado = z.output<typeof DECIFRADO>

/** Só para a logística (`logistica ver`). Cifra que não abre (AAD, chave ou formato) → `null`, sem lançar. */
export function decifrarEndereco(cripto: Cripto, userId: string, cifra: string): EnderecoDecifrado | null {
  try {
    const lido = DECIFRADO.safeParse(JSON.parse(cripto.decifrar(cifra, aadDoEndereco(userId))))
    return lido.success ? lido.data : null
  } catch {
    return null
  }
}

/** "Avenida Paulista" → "Avenida P***": o tipo e a inicial do nome bastam para reconhecer. */
function logradouroMascarado(logradouro: string): string {
  const [primeira = '', ...resto] = logradouro.split(' ')
  const nome = resto.join(' ')
  return nome === '' ? primeira : `${primeira} ${nome.charAt(0)}***`
}

/**
 * Resumo mascarado do endereço do perfil, para o próprio participante (`conta endereco`, S-09): o tipo e a inicial
 * do logradouro, só o primeiro caractere do número, bairro, cidade/UF e só os 5 primeiros dígitos do CEP; o
 * complemento não sai. Ex.: "Avenida P***, 1*** · Bela Vista · São Paulo/SP · CEP 01310-***".
 */
export function resumoDoEndereco(
  endereco: Pick<EnderecoDecifrado, 'cep' | 'logradouro' | 'numero' | 'bairro' | 'cidade' | 'uf'>,
): string {
  const numero = endereco.numero === 'S/N' ? 'S/N' : endereco.numero.charAt(0) + '*'.repeat(endereco.numero.length - 1)
  const cep = endereco.cep.replace(/\D/g, '').slice(0, 5)
  const { bairro, cidade, uf } = endereco
  return `${logradouroMascarado(endereco.logradouro)}, ${numero} · ${bairro} · ${cidade}/${uf} · CEP ${cep}-***`
}

/** Minúsculas, sem acento nem pontuação, espaços únicos: "Rua X, 10" e "rua x 10" dão o mesmo texto. */
export function normalizarParaHash(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** 64 hex (o formato do CHECK de `redemptions.endereco_hash`): `HMAC("end:v1:<cep>|<número>|<complemento>")`. */
export function hashDoEndereco(sinais: Sinais, endereco: Pick<Endereco, 'cep' | 'numero' | 'complemento'>): string {
  const cep = endereco.cep.replace(/\D/g, '')
  const partes = [cep, normalizarParaHash(endereco.numero), normalizarParaHash(endereco.complemento ?? '')]
  return sinais.hash('end', `v1:${partes.join('|')}`)
}
