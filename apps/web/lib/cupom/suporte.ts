import { canalDeAtendimentoValido } from '@baly/core/leituras/esquemas'

/**
 * "Falar com o suporte" (F6; contrato §2.8): só com o `suporte_url` do `regras`, em `https://` (ex.: WhatsApp) ou
 * `mailto:` (brindes_especificacao: o canal é definido pelo administrador, pela mesma regra do servidor). A mensagem
 * pronta leva no máximo o protocolo (cupom, brinde ou LGPD), nunca CPF, e-mail ou nome: no `https`, em `text`; no
 * `mailto`, no assunto. Puro.
 */

const PROTOCOLOS = [/^C-\d{1,15}$/, /^BALY-\d{4}-\d{6,12}$/, /^LGPD-\d{6,12}$/]

export function linkDoSuporte(url: string | null, protocolo?: string): string | null {
  if (url === null || !canalDeAtendimentoValido(url)) return null
  const alvo = new URL(url)
  if (protocolo !== undefined && PROTOCOLOS.some((p) => p.test(protocolo))) {
    alvo.searchParams.set(alvo.protocol === 'mailto:' ? 'subject' : 'text', `Protocolo ${protocolo}`)
  }
  return alvo.toString()
}
