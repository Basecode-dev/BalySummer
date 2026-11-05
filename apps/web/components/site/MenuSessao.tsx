'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { rotulosDoSite } from '@/lib/mensagens'
import { temMarcador } from '@/lib/marcador'
import { cx } from './estilos.ts'

/**
 * Ações do cabeçalho (CONTRATO-TELAS S6; guia do front §6.2): as artes "Entrar" e "Cadastre-se" do colega. A página é
 * estática: o servidor não sabe quem é a pessoa. Depois da hidratação, este componente lê **só** o cookie marcador
 * (sem dado, o único legível por JS) e, com sessão, troca as artes por "Minha conta" (o botão azul do próprio CSS do
 * colega). Quem decide se a sessão vale é o serviço, em `/app`.
 */

// O cookie não avisa quando muda: lido a cada renderização do cliente.
const assinar = () => () => undefined
const lerNoCliente = () => temMarcador(document.cookie)
const lerNoServidor = () => false

export function MenuSessao() {
  const logado = useSyncExternalStore(assinar, lerNoCliente, lerNoServidor)
  if (logado) {
    return (
      <Link className={cx('botao botao--azul botao--pequeno')} href="/app">
        {rotulosDoSite.minha_conta}
      </Link>
    )
  }
  return (
    <>
      <Link className={cx('cta-svg cta-svg--nav')} href="/entrar">
        <img src="/img/cta-entrar.svg" width={358} height={143} alt="Entrar" />
      </Link>
      <Link className={cx('cta-svg cta-svg--nav')} href="/cadastro">
        <img src="/img/cta-cadastrese.svg" width={480} height={156} alt="Cadastre-se" />
      </Link>
    </>
  )
}
