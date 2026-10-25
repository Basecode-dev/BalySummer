import { hmacSha256Hex, lerPepper } from './hmac.ts'

/**
 * HMAC dos contadores e dos sinais antifraude com `SIGNALS_HMAC_KEY` (S-01; skill lgpd-dados-pessoais §1): IP,
 * aparelho, user-agent e e-mail nunca vão crus ao banco. O uso entra no HMAC (`<uso>:<valor>`), então o mesmo valor
 * em usos diferentes dá hashes diferentes, e sem a chave o hash não identifica ninguém. Só no servidor.
 */
export interface Sinais {
  /** 64 hex: `HMAC(chave, "<uso>:<valor>")`. */
  hash(uso: string, valor: string): string
  /** `<uso>:<64 hex>`, o formato que `rate_hit_srv` e `login_*_srv` aceitam (`^[a-z_]+:[0-9a-f]{64}$`). */
  chave(uso: string, valor: string): string
}

const USO = /^[a-z_]{1,40}$/

/** Lança se a chave não tiver 32 bytes em base64 (a mensagem nunca traz a chave). */
export function criarSinais(base64: string): Sinais {
  const chave = lerPepper(base64)
  const hash = (uso: string, valor: string): string => {
    if (!USO.test(uso)) throw new Error('uso_invalido')
    return hmacSha256Hex(chave, `${uso}:${valor}`)
  }
  return { hash, chave: (uso, valor) => `${uso}:${hash(uso, valor)}` }
}
