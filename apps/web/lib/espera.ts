import type { NextConfig } from 'next'

/**
 * Página de espera (09/11, decisão do responsável): enquanto `ESPERA_LIGADA`, todo o promobaly.com.br vai para
 * `/espera`, até a área de quem já está logado. Ficam de fora só o painel da equipe (`/admin`, decisão do responsável),
 * os crons (`/api`), os arquivos do Next (`/_next/`: o JavaScript e o CSS de todas as páginas) e da Vercel, as imagens,
 * as fontes e o `.well-known`. Sem link para o regulamento (decisão do responsável; P-280).
 *
 * O `/_next/` fica explícito: o Next o protege sozinho no próprio servidor e no testador, mas a Vercel monta o
 * redirecionamento do padrão bruto. Sem ele, no ar, o painel recebia a espera no lugar do JavaScript e quebrava (09/11).
 *
 * O `vai-de-baly.vercel.app` não entra: segue com o site inteiro para os testes, que gravam na produção (P-266).
 * Redirecionamento temporário (307), nunca permanente: o navegador não o guarda, e o site volta no deploy que desligar.
 * Desligada em 09/11, na reabertura (o SMTP do Google funcionando; P-280). Para ligar de novo: `ESPERA_LIGADA = true`.
 */
export const ESPERA_LIGADA = false

type Redirecionamento = Awaited<ReturnType<NonNullable<NextConfig['redirects']>>>[number]

/** O domínio oficial e o `www` (que a Vercel já manda para o principal; fica por garantia). */
const HOST_OFICIAL = '(?:www\\.)?promobaly\\.com\\.br'

/** Todo caminho, menos a espera, o painel, os crons, os arquivos do Next e da Vercel, imagens, fontes e `.well-known`. */
const FORA_DA_ESPERA = '/((?!espera$|admin(?:/|$)|api/|_next(?:/|$)|_vercel/|img/|fonts/|\\.well-known/).*)'

export function redirecionamentosDaEspera(ligada: boolean = ESPERA_LIGADA): Redirecionamento[] {
  if (!ligada) return []
  return [
    {
      source: FORA_DA_ESPERA,
      has: [{ type: 'host', value: HOST_OFICIAL }],
      destination: '/espera',
      permanent: false,
    },
  ]
}
