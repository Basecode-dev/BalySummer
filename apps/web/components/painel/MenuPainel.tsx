'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { classes } from '@/components/ui/classes'
import { telaDoCaminho } from '@/lib/equipe/telas'
import type { ItemDoMenu } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'
import estilos from './painel.module.css'

/**
 * Menu lateral do painel (Q6): **só** os itens que o servidor mandou (`eu.telas`); nada de papel escolhido no cliente.
 * Abaixo de 960 px vira gaveta, aberta pelo botão da barra. O contador da moderação é o `fila.total`.
 */
export interface PropsMenuPainel {
  readonly itens: readonly ItemDoMenu[]
  readonly contadorDaFila: number | null
  /** O rodapé (pessoa, sessão, sair), montado no servidor. */
  readonly pe: ReactNode
  readonly children: ReactNode
}

export function MenuPainel({ itens, contadorDaFila, pe, children }: PropsMenuPainel) {
  const caminho = usePathname()
  const atual = telaDoCaminho(caminho, itens)
  const [aberto, setAberto] = useState(false)

  // Trocar de página fecha a gaveta.
  useEffect(() => {
    setAberto(false)
  }, [caminho])

  useEffect(() => {
    if (!aberto) return
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false)
    }
    document.addEventListener('keydown', fechar)
    return () => {
      document.removeEventListener('keydown', fechar)
    }
  }, [aberto])

  return (
    <div className={estilos.grade}>
      <aside
        id="menu-painel"
        className={classes(estilos.lateral, aberto && estilos.lateralAberta)}
        aria-label="Menu do painel"
      >
        <div className={estilos.faixa} />
        <Link className={estilos.marca} href="/admin">
          <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
          <span>
            Painel Vai de Baly<small>Equipe Baly</small>
          </span>
        </Link>
        <nav aria-label="Telas do painel">
          <ul className={estilos.menu}>
            {itens.map((item) => (
              <li key={item.tela}>
                <Link
                  className={estilos.itemDoMenu}
                  href={item.rota}
                  aria-current={atual === item.tela ? 'page' : undefined}
                >
                  {item.rotulo}
                  {item.tela === 'moderacao' && contadorDaFila !== null ? (
                    <span className={estilos.contador}>
                      <span className="sr-only">, na fila: </span>
                      {contadorDaFila}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={estilos.pe}>{pe}</div>
      </aside>
      {aberto ? (
        <button
          type="button"
          className={estilos.fundoDoMenu}
          aria-label={rotulosDoPainel.fechar_menu}
          onClick={() => {
            setAberto(false)
          }}
        />
      ) : null}
      <div className={estilos.corpo}>
        <div className={estilos.barra}>
          <button
            type="button"
            className={estilos.botaoMenu}
            aria-controls="menu-painel"
            aria-expanded={aberto}
            aria-label={rotulosDoPainel.abrir_menu}
            onClick={() => {
              setAberto(true)
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
          <b>Painel</b>
        </div>
        <main id="conteudo" className={estilos.conteudo}>
          {children}
        </main>
      </div>
    </div>
  )
}
