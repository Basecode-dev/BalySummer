import { isIPv4 } from 'node:net'

declare const marcaIp: unique symbol

/**
 * IP de quem fez a requisição, como o adaptador o recebeu de uma fonte confiável: na Vercel, `x-real-ip`; na CLI, o
 * IP sintético da persona. Só `criarIpConfiavel` (em `adaptador.ts`) cria este tipo, e o lint proíbe `as IpConfiavel`
 * no resto do código: o serviço nunca lê um cabeçalho que o cliente pode forjar (`X-Forwarded-For`).
 */
export type IpConfiavel = string & { readonly [marcaIp]: 'IpConfiavel' }

/** Forma canônica do IPv6 (minúsculas, zeros comprimidos), pelo serializador do WHATWG URL. */
export function canonicoIpv6(ip: string): string {
  return new URL(`http://[${ip}]`).hostname.slice(1, -1)
}

function hextetos(canonico: string): string[] {
  const [cabeca = '', cauda] = canonico.split('::')
  const inicio = cabeca === '' ? [] : cabeca.split(':')
  const fim = cauda === undefined || cauda === '' ? [] : cauda.split(':')
  const zeros = cauda === undefined ? 0 : 8 - inicio.length - fim.length
  return [...inicio, ...Array.from({ length: zeros }, () => '0'), ...fim]
}

/**
 * Rede do IP para os limites por faixa (S-01): /24 no IPv4 e /48 no IPv6. IP é sinal fraco (CGNAT junta milhares de
 * pessoas): os limites finos ficam na conta, no e-mail e no aparelho.
 */
export function faixaDoIp(ip: IpConfiavel): string {
  if (isIPv4(ip)) return `${ip.split('.').slice(0, 3).join('.')}.0/24`
  const rede = [...hextetos(ip).slice(0, 3), '0', '0', '0', '0', '0'].join(':')
  return `${canonicoIpv6(rede)}/48`
}

/**
 * Cabeçalho que o Auth do Supabase usa como IP do cliente quando a chamada vem com a chave secreta e o "IP Address
 * Forwarding" está ligado. Sem ele, todos os participantes dividiriam os limites por IP do servidor.
 */
export function cabecalhosDoAuth(ip: IpConfiavel): { readonly 'Sb-Forwarded-For': string } {
  return { 'Sb-Forwarded-For': ip }
}
