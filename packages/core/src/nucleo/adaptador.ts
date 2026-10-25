import { isIPv4, isIPv6 } from 'node:net'
import { canonicoIpv6 } from './ip.ts'
import type { IpConfiavel } from './ip.ts'

/**
 * Só para os adaptadores (a CLI e, depois, o Next.js). O lint proíbe importar este módulo de dentro de
 * `packages/core`: um serviço nunca decide qual é o IP do cliente.
 */

const MAPEADO_EM_IPV6 = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/

/**
 * Valida e normaliza o IP que o adaptador obteve de fonte confiável. Lança `ip_invalido` para qualquer coisa que não
 * seja um único IPv4 ou IPv6 (lista, porta, colchetes, zona): é erro do adaptador, não do usuário.
 */
export function criarIpConfiavel(valor: string): IpConfiavel {
  const ip = valor.trim()
  if (isIPv4(ip)) return ip as IpConfiavel
  if (!isIPv6(ip) || ip.includes('%')) throw new Error('ip_invalido')
  const canonico = canonicoIpv6(ip)
  const mapeado = MAPEADO_EM_IPV6.exec(canonico)
  if (mapeado === null) return canonico as IpConfiavel
  const alto = Number.parseInt(mapeado[1] ?? '', 16)
  const baixo = Number.parseInt(mapeado[2] ?? '', 16)
  return `${alto >> 8}.${alto & 255}.${baixo >> 8}.${baixo & 255}` as IpConfiavel
}
