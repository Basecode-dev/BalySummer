import type { Metadata } from 'next'
import { ax } from '@/components/site/estilos'

/**
 * Página de espera (09/11, decisão do responsável; P-280): para onde o `lib/espera.ts` manda todo o promobaly.com.br
 * enquanto a espera estiver ligada. A tela dividida das telas de conta, com a arte da campanha, sem nenhum link para
 * fora (nem o regulamento, por decisão do responsável). Estática, sem dado por visita.
 */
export const metadata: Metadata = {
  title: { absolute: 'Em breve · Vai e Volta Baly' },
  robots: { index: false, follow: false },
}

export default function Espera() {
  return (
    <div className={ax('split')}>
      <div className={ax('split__imagem')}>
        {/* A mesma arte das telas de conta (`app/(acesso)/layout.tsx`). */}
        <picture>
          <source
            media="(max-width: 900px)"
            srcSet="/img/acesso/capa-mobile-860.webp 860w, /img/acesso/capa-mobile-1290.webp 1290w"
            sizes="100vw"
            width={1290}
            height={600}
          />
          <img
            className={ax('split__capa')}
            src="/img/acesso/capa-desktop-1000.webp"
            srcSet="/img/acesso/capa-desktop-1000.webp 1000w, /img/acesso/capa-desktop-1800.webp 1800w"
            sizes="50vw"
            width={1800}
            height={1600}
            alt="Campanha Vai e Volta Baly: compre e troque"
            fetchPriority="high"
          />
        </picture>
      </div>
      <div className={ax('split__lado')}>
        <header className={ax('split__topo')}>
          <span className={ax('topo__marca')}>
            <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
            <span>
              Vai e Volta<small>Baly · Verão 2026/27</small>
            </span>
          </span>
        </header>
        <main className={ax('split__form')} id="conteudo">
          <span className={ax('rotulo')}>Vai e Volta Baly</span>
          <h1>Em breve</h1>
          <p>
            Estamos preparando tudo para você. A campanha Vai de Baly já vale para compras a partir de 05/11/2026:
            guarde seus cupons fiscais. Voltamos em breve!
          </p>
        </main>
        <footer className={ax('split__pe')}>
          <span>Campanha Vai e Volta · Baly Brasil</span>
        </footer>
      </div>
    </div>
  )
}
