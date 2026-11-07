'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import type { MouseEvent, SyntheticEvent } from 'react'
import { classes } from '@/components/ui/classes'
import { cx, paginas } from './estilos.ts'
import { PRODUTOS_PARTICIPANTES } from './produtosParticipantes.ts'
import type { Pontos } from './produtosParticipantes.ts'

/**
 * Botão "Ver todos os produtos participantes" e o pop-up (`<dialog id="lista-produtos">`) da lista completa, como no
 * colega (index.html e site.js de 07/11), cada um no seu lugar da marcação: abre pelo botão, fecha no X, no fundo ou
 * com Esc, com a animação de saída. Sem suporte a `showModal` (ou sem JavaScript), o link leva ao Anexo I do
 * regulamento. A lista vem de `produtosParticipantes.ts`.
 */
const ID_DA_LISTA = 'lista-produtos'
const DURACAO_DA_SAIDA_MS = 270

function travarRolagem(travar: boolean) {
  const trava = paginas.listaAberta
  if (trava !== undefined) document.documentElement.classList.toggle(trava, travar)
}

const SELO: Readonly<Record<Pontos, string>> = { 1: '1 pt', 2: '2 pts', 3: '3 pts' }
const COR: Readonly<Record<Pontos, string>> = {
  1: 'lp__emb lp__emb--1',
  2: 'lp__emb lp__emb--2',
  3: 'lp__emb lp__emb--3',
}

export function BotaoListaDeProdutos() {
  function abrir(evento: MouseEvent<HTMLAnchorElement>) {
    const dlg = document.getElementById(ID_DA_LISTA)
    if (!(dlg instanceof HTMLDialogElement) || typeof dlg.showModal !== 'function') return
    evento.preventDefault()
    dlg.showModal()
    travarRolagem(true)
  }

  return (
    <Link className={cx('cta-svg produtos__cta')} href="/regulamento#anexo" onClick={abrir}>
      <img src="/img/cta-ver-lista.svg" width={1017} height={179} alt="Ver todos os produtos participantes" />
    </Link>
  )
}

export function JanelaListaDeProdutos() {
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
      className={classes(cx('lp'), fechando && cx('fechando'))}
      id={ID_DA_LISTA}
      aria-labelledby="t-lp"
      onClick={aoClicar}
      onCancel={aoCancelar}
      onClose={() => {
        travarRolagem(false)
      }}
    >
      <div className={cx('lp__caixa')}>
        <div className={cx('lp__topo')}>
          <h2 id="t-lp">Produtos participantes</h2>
          <button className={cx('lp__fechar')} type="button" data-fechar aria-label="Fechar">
            ×
          </button>
        </div>
        <p className={cx('lp__legenda')}>
          Pontos por unidade:{' '}
          <span className={cx('lp__emb lp__emb--1')}>
            <b>1 pt</b>
          </span>{' '}
          <span className={cx('lp__emb lp__emb--2')}>
            <b>2 pts</b>
          </span>{' '}
          <span className={cx('lp__emb lp__emb--3')}>
            <b>3 pts</b>
          </span>
        </p>
        <div className={cx('lp__lista')}>
          {PRODUTOS_PARTICIPANTES.map((linha) => (
            <section className={cx('lp__bloco')} key={linha.titulo}>
              <h3>{linha.titulo}</h3>
              <ul>
                {linha.produtos.map((produto) => (
                  <li key={produto.nome}>
                    <span className={cx('lp__nome')}>{produto.nome}</span>
                    <span className={cx('lp__embs')}>
                      {produto.embalagens.map((embalagem) => (
                        <span className={cx(COR[embalagem.pontos])} key={embalagem.rotulo}>
                          {embalagem.rotulo}
                          <b>{SELO[embalagem.pontos]}</b>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <p className={cx('lp__nota')}>
          Relação do Anexo I do regulamento. Baly Kids e Baly Limão 2 L: sabores e apresentações conforme relação
          complementar validada pela Baly. Produtos fora desta lista não geram pontos.
        </p>
      </div>
    </dialog>
  )
}
