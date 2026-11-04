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
