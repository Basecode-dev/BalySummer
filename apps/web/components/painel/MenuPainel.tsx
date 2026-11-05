'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Icone } from '@/components/app/Icone'
import { ICONES_DAS_TELAS, telaDoCaminho } from '@/lib/equipe/telas'
import type { ItemDoMenu } from '@/lib/equipe/telas'
import type { Tela } from '@baly/core/admin'
import { ProvedorDeAvisos } from './Avisos.tsx'
import { px } from './colega.ts'

/**
 * A moldura do painel do colega (`admin.html`): menu lateral com a marca, as telas e o rodapé da pessoa; no celular
 * (abaixo de 960 px), a barra de cima com o botão que abre o menu como gaveta (`menu-aberto`; clique fora ou `Esc`
 * fecha). **Só** os itens que o servidor mandou (`eu.telas`); nada de papel escolhido no cliente. Os contadores vêm
 * do servidor (fila da moderação; entregas e alertas do painel da gestão).
 */
export interface PropsMenuPainel {
  readonly itens: readonly ItemDoMenu[]
  readonly contadores: Readonly<Partial<Record<Tela, number>>>
  /** O rodapé (pessoa, sessão, sair), montado no servidor. */
  readonly pe: ReactNode
  readonly children: ReactNode
}

export function MenuPainel({ itens, contadores, pe, children }: PropsMenuPainel) {
  const caminho = usePathname()
  const atual = telaDoCaminho(caminho, itens)
  const [aberto, setAberto] = useState(false)
  const lateral = useRef<HTMLElement>(null)
  const botao = useRef<HTMLButtonElement>(null)

  // Trocar de página fecha a gaveta.
  useEffect(() => {
    setAberto(false)
  }, [caminho])

  useEffect(() => {
    if (!aberto) return
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false)
    }
    const clique = (e: MouseEvent) => {
      const alvo = e.target
      if (!(alvo instanceof Node)) return
      if (lateral.current?.contains(alvo) === true || botao.current?.contains(alvo) === true) return
      setAberto(false)
    }
    document.addEventListener('keydown', tecla)
    document.addEventListener('click', clique)
    return () => {
      document.removeEventListener('keydown', tecla)
      document.removeEventListener('click', clique)
    }
  }, [aberto])

  return (
    <div className={px('raiz painel', aberto && 'menu-aberto')}>
      <ProvedorDeAvisos>
        <div className={px('painel__grade')}>
          <aside ref={lateral} className={px('lateral')} id="menu-painel" aria-label="Menu do painel">
            <div className={px('topo__faixa')} />
            <Link className={px('lateral__marca')} href="/admin">
              <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
              <span>
                Painel Vai e Volta<small>Equipe Baly</small>
              </span>
            </Link>
            <nav className={px('pilha')} style={{ '--g': '2px' } as CSSProperties}>
              {itens.map((item) => {
                const contador = contadores[item.tela]
                return (
                  <Link
                    key={item.tela}
                    className={px('menu')}
                    href={item.rota}
                    aria-current={atual === item.tela ? 'page' : undefined}
                  >
                    <Icone nome={ICONES_DAS_TELAS[item.tela]} />
                    {item.rotulo}
                    {contador === undefined ? null : <span className={px('contador-menu')}>{contador}</span>}
                  </Link>
                )
              })}
            </nav>
            <div className={px('lateral__pe')}>{pe}</div>
          </aside>
          <div className={px('painel__corpo')}>
            <div className={px('painel__barra')}>
              <button
                ref={botao}
                className={px('icone-btn')}
                type="button"
                aria-controls="menu-painel"
                aria-expanded={aberto}
                aria-label="Abrir menu"
                onClick={() => {
                  setAberto((a) => !a)
                }}
              >
                <Icone nome="menu" />
              </button>
              <img src="/img/selo-mini.webp" width={112} height={110} alt="" />
              <b>Painel</b>
            </div>
            <main className={px('conteudo')} id="conteudo">
              {children}
            </main>
          </div>
        </div>
      </ProvedorDeAvisos>
    </div>
  )
}
