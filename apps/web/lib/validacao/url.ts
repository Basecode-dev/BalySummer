import { canalDeAtendimentoValido } from '@baly/core/leituras/esquemas'

/**
 * Canal de atendimento (`regras.suporte_url`, brindes_especificacao): `https://` (ex.: WhatsApp) ou `mailto:`, até 300
 * caracteres, pela mesma regra do servidor. Qualquer outra coisa (`javascript:`, `data:`, `http:`, relativo) → `null`
 * e o link "Atendimento" não aparece.
 */
export function urlDeAtendimento(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null
  const limpo = valor.trim()
  return canalDeAtendimentoValido(limpo) ? limpo : null
}

/**
 * Link externo só com URL vinda do servidor e só `https://` (análise do front, S-15): nada de `javascript:`, `data:`,
 * `http:` ou caminho relativo disfarçado. Devolve a URL normalizada, ou `null` (e o link não aparece).
 */
export function urlHttps(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined || valor.trim() === '') return null
  try {
    const url = new URL(valor.trim())
    return url.protocol === 'https:' && url.username === '' && url.password === '' ? url.href : null
  } catch {
    return null
  }
}
