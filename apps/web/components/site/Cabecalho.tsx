import Link from 'next/link'
import { CAMPANHA } from './conteudo.ts'
import { MenuSessao } from './MenuSessao.tsx'
import { NavPrincipal } from './NavPrincipal.tsx'
import estilos from './site.module.css'

/**
 * Cabeçalho do site (S6). A marca é texto: o selo das artes do colega traz o nome antigo ("Campanha Vai e Volta ·
 * Compre e troque") e não vai ao ar. Laranja da campanha com texto escuro (5,3:1, AA).
 */
export function Cabecalho() {
  return (
    <header className={estilos.cabecalho}>
      <div className={estilos.cabecalhoConteudo}>
        <Link href="/" className={estilos.marca} aria-label={`${CAMPANHA}: início`}>
          <span className={estilos.marcaBaly} aria-hidden="true">
            Baly
          </span>
          <span className={estilos.marcaCampanha} aria-hidden="true">
            Energia Boa
            <br />
            Sempre Volta
          </span>
        </Link>
        <NavPrincipal />
        <MenuSessao />
      </div>
    </header>
  )
}
