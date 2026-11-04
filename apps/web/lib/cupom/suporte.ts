/**
 * "Falar com o suporte" (F6; contrato §2.8): só com o `suporte_url` do `regras` em HTTPS. A mensagem pronta leva no
 * máximo o protocolo (cupom, brinde ou LGPD), nunca CPF, e-mail ou nome. Puro.
 */

const PROTOCOLOS = [/^C-\d{1,15}$/, /^BALY-\d{4}-\d{6,12}$/, /^LGPD-\d{6,12}$/]

export function linkDoSuporte(url: string | null, protocolo?: string): string | null {
  if (url === null) return null
  let alvo: URL
  try {
    alvo = new URL(url)
  } catch {
    return null
  }
  if (alvo.protocol !== 'https:' || alvo.username !== '' || alvo.password !== '') return null
  if (protocolo !== undefined && PROTOCOLOS.some((p) => p.test(protocolo))) {
    alvo.searchParams.set('text', `Protocolo ${protocolo}`)
  }
  return alvo.toString()
}
