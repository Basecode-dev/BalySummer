/**
 * S-16 (P-340): o link da página de rastreio que a logística informa com o código e que vai ao participante no sino e
 * por e-mail. O mesmo formato que o banco confere (`private.link_de_rastreio_valido`, migração rastreio_link): só
 * `https://`, um domínio (sem porta nem usuário: uma porta acima de 65535 passaria no formato e quebraria o `URL`) e
 * o caminho sem espaço, caractere de controle, aspas, `<`, `>` nem barra
 * invertida; até 300 caracteres. Qualquer transportadora (decisão do responsável, 25/11).
 */
const LINK_DE_RASTREIO =
  /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+([/?#][^\s\p{Cc}"<>\\]*)?$/u

export const TAMANHO_MAXIMO_DO_LINK = 300

export function ehLinkDeRastreio(valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length <= TAMANHO_MAXIMO_DO_LINK && LINK_DE_RASTREIO.test(valor)
}

/** O domínio do link (para a tela mostrar ao lado: "rastreio em correios.com.br"). */
export function dominioDoLink(link: string): string {
  try {
    return new URL(link).hostname
  } catch {
    return ''
  }
}
