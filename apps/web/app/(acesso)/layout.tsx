import Link from 'next/link'
import type { ReactNode } from 'react'
import { urlDeAtendimento } from '@/lib/validacao/url'
import { lerRegrasDoSite } from '@/components/site/dadosPublicos'
import { ax } from '@/components/site/estilos'

/**
 * Telas de conta (cadastro, verificar, entrar, recuperar a senha): a tela dividida do colega (`cadastro.html`,
 * `entrar.html`…), sem o cabeçalho do site: à esquerda, o quadro azul reservado para a imagem da campanha; à direita,
 * a marca, o formulário da página e o rodapé simples. Estática (○): o `regras` vem pelo `publico()` e só dá o destino
 * do link "Suporte" (P-172; sem o canal, o texto aparece sem destino).
 */
export const revalidate = 60

export default async function LayoutDeAcesso({ children }: { readonly children: ReactNode }) {
  const { suporteUrl } = await lerRegrasDoSite()
  const suporte = urlDeAtendimento(suporteUrl)

  return (
    <div className={ax('split')}>
      <div className={ax('split__imagem')} role="img" aria-label="Espaço reservado para imagem da campanha">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="2" />
          <path d="m21 16-5-5-8 9" />
        </svg>
        <b>Imagem da campanha</b>
        <span>Espaço reservado para a imagem</span>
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
