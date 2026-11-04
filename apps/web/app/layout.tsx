import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import type { ReactNode } from 'react'
import { rotulosDaBase } from '@/lib/mensagens'
import './tokens.css'

/**
 * Raiz do site: `lang="pt-BR"`, as fontes do colega servidas pelo próprio site (`next/font/local`, sem ida a terceiro;
 * licença OFL em `public/fonts/`) e o link "Pular para o conteúdo". Nada de cookie, cabeçalho ou dado por visita aqui:
 * as páginas públicas continuam estáticas.
 */

const montserrat = localFont({
  src: [
    { path: '../public/fonts/montserrat-400.woff2', weight: '400', style: 'normal' },
    { path: '../public/fonts/montserrat-600.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--fonte-montserrat',
  display: 'swap',
})

const firaSans = localFont({
  src: '../public/fonts/fira-sans-600.woff2',
  weight: '600',
  variable: '--fonte-fira-sans',
  display: 'swap',
  preload: false,
})

const firaLetreiro = localFont({
  src: '../public/fonts/fira-sans-extra-condensed-900.woff2',
  weight: '900',
  variable: '--fonte-fira-letreiro',
  display: 'swap',
  preload: false,
})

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
  return (
    <html lang="pt-BR" className={`${montserrat.variable} ${firaSans.variable} ${firaLetreiro.variable}`}>
      <body>
        <a className="sr-only pular-conteudo" href="#conteudo">
          {rotulosDaBase.pular_para_o_conteudo}
        </a>
        {children}
      </body>
    </html>
  )
}
