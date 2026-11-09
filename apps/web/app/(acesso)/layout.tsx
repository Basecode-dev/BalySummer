import Link from 'next/link'
import type { ReactNode } from 'react'
import { urlDeAtendimento } from '@/lib/validacao/url'
import { lerRegrasDoSite } from '@/components/site/dadosPublicos'
import { ax } from '@/components/site/estilos'

/**
 * Telas de conta (cadastro, verificar, entrar, recuperar a senha): a tela dividida do colega (`cadastro.html`,
 * `entrar.html`…), sem o cabeçalho do site: à esquerda, a arte da campanha que o colega fez para o quadro reservado
 * (08/11; no celular, uma faixa no topo); à direita,
 * a marca, o formulário da página e o rodapé simples. Estática (○): o `regras` vem pelo `publico()` e só dá o destino
 * do link "Suporte" (P-172; sem o canal, o texto aparece sem destino).
 */
export const revalidate = 60

export default async function LayoutDeAcesso({ children }: { readonly children: ReactNode }) {
  const { suporteUrl } = await lerRegrasDoSite()
  const suporte = urlDeAtendimento(suporteUrl)

  return (
    <div className={ax('split')}>
      <div className={ax('split__imagem')}>
        {/* A arte da campanha (08/11): a vertical na tela larga, a faixa de 200 px no celular (até 900 px); cada uma
            em dois tamanhos, e o navegador escolhe pelo tamanho e pela densidade da tela. */}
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
          <Link className={ax('topo__marca')} href="/">
            <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
            <span>
              Vai e Volta<small>Baly · Verão 2026/27</small>
            </span>
          </Link>
          <Link href="/">← Voltar ao site</Link>
        </header>
        {children}
        <footer className={ax('split__pe')}>
          <span>Campanha Vai e Volta · Baly Brasil</span>
          <nav>
            <Link href="/regulamento">Regulamento</Link>
            <Link href="/regulamento#privacidade">Privacidade</Link>
            {suporte === null ? <a>Suporte</a> : <a href={suporte}>Suporte</a>}
          </nav>
        </footer>
      </div>
    </div>
  )
}
