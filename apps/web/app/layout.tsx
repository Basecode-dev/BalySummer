import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { preload } from 'react-dom'
import { rotulosDaBase } from '@/lib/mensagens'
import './fontes.css'
import './tokens.css'

/**
 * Raiz do site: `lang="pt-BR"`, as fontes do colega servidas pelo próprio site (sem ida a terceiro; licença OFL em
 * `public/fonts/`) e o link "Pular para o conteúdo". Nada de cookie, cabeçalho ou dado por visita aqui: as páginas
 * públicas continuam estáticas.
 *
 * Fontes: `@font-face` com os nomes do colega em `fontes.css` (o CSS dele portado usa as famílias pelo nome; com o
 * `next/font/local`, os nomes gerados não batiam e o mesmo arquivo baixava duas vezes). O Montserrat é pré-carregado em
 * todas as páginas (como fazia o `next/font`); as Fira, só no site público (`app/(site)/layout.tsx`).
 */

export const metadata: Metadata = {
  title: { default: 'Baly Energia Boa Sempre Volta', template: '%s · Baly Energia Boa Sempre Volta' },
  description:
    'Compre Baly, cadastre a nota fiscal e ganhe brindes a cada faixa de pontos. Compras e cadastros de 05/11/2026 a 28/02/2027.',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#005da9',
}

export default function RaizDoSite({ children }: { readonly children: ReactNode }) {
  preload('/fonts/montserrat-400.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  preload('/fonts/montserrat-600.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  return (
    <html lang="pt-BR">
      <body>
        <a className="sr-only pular-conteudo" href="#conteudo">
          {rotulosDaBase.pular_para_o_conteudo}
        </a>
        {children}
      </body>
    </html>
  )
}
