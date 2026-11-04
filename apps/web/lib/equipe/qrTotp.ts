/**
 * O QR do TOTP (Q3; guia do front §A.3): o `admin mfa iniciar` entrega o SVG que o Auth gera, já como URL
 * `data:image/svg+xml…`, uma vez. A tela só o põe no `src` de um `<img>` (dentro de `<img>`, o SVG não executa script
 * nem carrega nada externo) e descarta depois. **Nunca** vai ao DOM como HTML (`dangerouslySetInnerHTML` é proibido).
 *
 * O SVG do Auth pode chegar cru depois da vírgula (`data:image/svg+xml;utf-8,<svg …>`): um `#` cru cortaria a URL
 * (vira fragmento). Por isso o corpo é decodificado e codificado de novo, inteiro, com `encodeURIComponent`.
 */
const TAMANHO_MAXIMO = 1_000_000
const PREFIXO = 'data:image/svg+xml'

function decodificado(corpo: string): string {
  try {
    return decodeURIComponent(corpo)
  } catch {
    // `%` solto no SVG cru (ex.: `width="100%"`): o corpo já está em claro.
    return corpo
  }
}

/** A URL `data:` para o `<img>`, ou `null` com formato inesperado (a tela mostra `erro_interno`). */
export function srcQrTotp(qrSvg: string): string | null {
  const valor = qrSvg.trim()
  if (valor.length === 0 || valor.length > TAMANHO_MAXIMO) return null
  let svg: string
  if (valor.startsWith(PREFIXO)) {
    const virgula = valor.indexOf(',')
    if (virgula < 0) return null
    const cabecalho = valor.slice(0, virgula)
    const corpo = valor.slice(virgula + 1)
    if (cabecalho.includes(';base64')) {
      return /^[A-Za-z0-9+/=\s]+$/.test(corpo) ? valor : null
    }
    svg = decodificado(corpo)
  } else if (valor.startsWith('<')) {
    // SVG cru (`<svg …>` ou `<?xml …?><svg …>`), sem o prefixo `data:`.
    svg = valor
  } else {
    return null
  }
  if (!/<svg[\s>]/i.test(svg)) return null
  return `${PREFIXO};charset=utf-8,${encodeURIComponent(svg)}`
}
