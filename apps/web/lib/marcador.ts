/**
 * O marcador de sessão (arquitetura do apps/web §2): cookie **sem dado** (valor `1`), criado e apagado pelo servidor
 * junto com a sessão do participante. É o único cookie legível pelo JavaScript: o site estático o usa só para
 * trocar "Entrar" por "Minha conta" no menu (S6). Quem decide se a sessão vale é sempre o serviço.
 *
 * Sem `server-only`: o menu do site (cliente) importa o nome daqui.
 */

/** Na Vercel (HTTPS), com o prefixo `__Host-` (Secure, Path=/, sem Domain); fora dela (http://localhost), sem. */
export const COOKIE_MARCADOR = { vercel: '__Host-baly_m', local: 'baly_m' } as const

/** `true` se o texto de `document.cookie` traz o marcador (em qualquer dos dois nomes). */
export function temMarcador(textoDosCookies: string): boolean {
  return textoDosCookies
    .split(';')
    .map((parte) => parte.trim())
    .some((parte) => parte === `${COOKIE_MARCADOR.vercel}=1` || parte === `${COOKIE_MARCADOR.local}=1`)
}
