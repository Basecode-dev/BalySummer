import type { ReactNode } from 'react'
import estilos from './acesso.module.css'

/**
 * Moldura das telas de acesso: o canhoto azul (chamada e, no computador, os passos) e a ficha com o título e o
 * formulário. Servidor: o formulário (cliente) entra como `children`.
 */
export interface PropsFichaDeAcesso {
  readonly rotulo: string
  readonly titulo: string
  readonly subtitulo?: string
  readonly chamada: string
  readonly passos?: readonly string[]
  readonly children: ReactNode
}

export function FichaDeAcesso({ rotulo, titulo, subtitulo, chamada, passos = [], children }: PropsFichaDeAcesso) {
  return (
    <main id="conteudo" className={estilos.pagina}>
      <div className={estilos.cartao}>
        <aside className={estilos.lateral} aria-label="Sobre a campanha">
          <p className={estilos.chamada}>{chamada}</p>
          {passos.length === 0 ? null : (
            <ol className={estilos.passosLaterais}>
              {passos.map((passo) => (
                <li key={passo}>{passo}</li>
              ))}
            </ol>
          )}
        </aside>
        <div className={estilos.principal}>
          <p className={estilos.rotulo}>{rotulo}</p>
          <h1 className={estilos.titulo}>{titulo}</h1>
          {subtitulo === undefined ? null : <p className={estilos.subtitulo}>{subtitulo}</p>}
          {children}
        </div>
      </div>
    </main>
  )
}
