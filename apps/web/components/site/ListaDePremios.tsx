'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import type { MouseEvent, SyntheticEvent } from 'react'
import { classes } from '@/components/ui/classes'
import { cx, paginas } from './estilos.ts'

/**
 * Botão "Ver lista de prêmios" e o pop-up (`<dialog id="lista-premios">`) da lista, como no colega (index.html e
 * site.js), cada um no seu lugar da marcação: abre pelo botão, fecha no X, no fundo ou com Esc, com a animação de
 * saída. Sem suporte a `showModal` (ou sem JavaScript), o link leva à página de prêmios.
 */
const ID_DA_LISTA = 'lista-premios'
const DURACAO_DA_SAIDA_MS = 270

function travarRolagem(travar: boolean) {
  const trava = paginas.listaAberta
  if (trava !== undefined) document.documentElement.classList.toggle(trava, travar)
}

export function BotaoListaDePremios() {
  function abrir(evento: MouseEvent<HTMLAnchorElement>) {
    const dlg = document.getElementById(ID_DA_LISTA)
    if (!(dlg instanceof HTMLDialogElement) || typeof dlg.showModal !== 'function') return
    evento.preventDefault()
    dlg.showModal()
    travarRolagem(true)
  }

  return (
    <Link
      className={cx('exclusivos__botao exclusivos__cta atraso-35')}
      data-anima="subir"
      href="/premios"
      onClick={abrir}
    >
      <img src="/img/premios/cta-lista-premios.svg" width={563} height={153} alt="Ver lista de prêmios" />
    </Link>
  )
}

export function JanelaListaDePremios() {
  const janela = useRef<HTMLDialogElement>(null)
  const [fechando, setFechando] = useState(false)

  function fechar() {
    const dlg = janela.current
    if (dlg === null || !dlg.open || fechando) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dlg.close()
      return
    }
    setFechando(true)
    setTimeout(() => {
      setFechando(false)
      dlg.close()
    }, DURACAO_DA_SAIDA_MS)
  }

  function aoClicar(evento: MouseEvent<HTMLDialogElement>) {
    const alvo = evento.target
    if (alvo === janela.current || (alvo instanceof Element && alvo.closest('[data-fechar]') !== null)) fechar()
  }

  function aoCancelar(evento: SyntheticEvent<HTMLDialogElement>) {
    evento.preventDefault()
    fechar()
  }

  return (
    <dialog
      ref={janela}
      className={classes(cx('lista'), fechando && cx('fechando'))}
      id={ID_DA_LISTA}
      aria-labelledby="t-lista"
      onClick={aoClicar}
      onCancel={aoCancelar}
      onClose={() => {
        travarRolagem(false)
      }}
    >
      <div className={cx('lista__caixa')}>
        <button className={cx('lista__fechar')} type="button" data-fechar aria-label="Fechar lista de prêmios">
          <span />
          <span />
        </button>
        <h2 className={cx('lista__titulo')} id="t-lista">
          <img src="/img/premios/lista-titulo.svg" width={496} height={122} alt="Lista de prêmios" />
        </h2>
        <p className={cx('lista__sub')}>
          Cada faixa de pontos atingida desbloqueia uma recompensa, sem descontar seus pontos. Chegou a 200, leva todas.
        </p>
        <ul className={cx('lista__itens')}>
          <li className={cx('estrela--roxo')}>
            <img src="/img/premios/lista-mini-cooler.webp" alt="" loading="lazy" width={310} height={560} />
            <span>
              Mini cooler<small>75 pts</small>
            </span>
          </li>
          <li className={cx('estrela--laranja')}>
            <img src="/img/premios/lista-energito.webp" alt="" loading="lazy" width={346} height={560} />
            <span>
              Energito<small>45 pts</small>
            </span>
          </li>
          <li className={cx('estrela--azul')}>
            <img src="/img/premios/lista-kit-baly.webp" alt="" loading="lazy" width={611} height={560} />
            <span>
              Latas Baly<small>45 e 75 pts</small>
            </span>
          </li>
          <li className={cx('estrela--verde')}>
            <img src="/img/premios/lista-ioios.webp" alt="" loading="lazy" width={407} height={560} />
            <span>
              Ioiôs<small>30 a 150 pts</small>
            </span>
          </li>
          <li className={cx('estrela--verde-claro')}>
            <img src="/img/premios/lista-frasqueira.webp" alt="" loading="lazy" width={1000} height={453} />
            <span>
              Caixa Baly Verão<small>200 pts</small>
            </span>
          </li>
        </ul>
        <Link className={cx('lista__cta')} href="/cadastro">
          <img src="/img/premios/cta-cadastre.svg" width={873} height={156} alt="Cadastre-se e comece a juntar" />
        </Link>
      </div>
    </dialog>
  )
}
