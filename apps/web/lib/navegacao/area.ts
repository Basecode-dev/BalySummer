/**
 * A entrada na área do participante (`/app`) recarrega a página (10/11, P-286). A CSP vale para o documento inteiro e
 * não muda numa navegação interna do Next: aberto numa página pública (CSP fixa do `next.config.ts`, sem o Supabase em
 * `connect-src`), o documento levava essa CSP para dentro do `/app`, e o envio da foto ao Storage era bloqueado
 * ("Não conseguimos enviar a foto"). Com o documento carregado no `/app`, vale a CSP da borda (`proxy.ts`), com o nonce
 * e a origem do Supabase. A CSP pública continua sem o Supabase em `connect-src`.
 */
export const AREA = '/app'

/** Depois do login e da confirmação do cadastro. O destino é fixo: nada que vem do servidor vira endereço. */
export function entrarNaArea(): void {
  window.location.assign(AREA)
}

/**
 * Verdadeiro quando o documento atual nasceu fora da área: a URL da navegação que abriu o documento
 * (`PerformanceNavigationTiming.name`) não é `/app` nem `/app/…`. Aí a página está com a CSP de outra rota e precisa
 * recarregar. Sem a URL (navegador sem a API) ou com uma URL que não se lê, falso: na dúvida, não recarrega.
 */
export function documentoNasceuFora(urlDoDocumento: string | undefined, area: string = AREA): boolean {
  if (urlDoDocumento === undefined || urlDoDocumento === '') return false
  let caminho: string
  try {
    caminho = new URL(urlDoDocumento).pathname
  } catch {
    return false
  }
  return !(caminho === area || caminho.startsWith(`${area}/`))
}
