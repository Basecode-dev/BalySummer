'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { rotulosDoSite } from '@/lib/mensagens'
import { temMarcador } from '@/lib/marcador'
import estilos from './site.module.css'

/**
 * Menu da sessão no cabeçalho (CONTRATO-TELAS S6; guia do front §6.2). A página é estática: o servidor não sabe quem
 * é a pessoa. Depois da hidratação, este componente lê **só** o cookie marcador (sem dado, o único legível por JS) e
 * troca "Entrar / Cadastre-se" por "Minha conta". Quem decide se a sessão vale é o serviço, em `/app`.
 */

// O cookie não avisa quando muda: lido a cada renderização do cliente.
const assinar = () => () => undefined
const lerNoCliente = () => temMarcador(document.cookie)
const lerNoServidor = () => false

export function MenuSessao() {
  const logado = useSyncExternalStore(assinar, lerNoCliente, lerNoServidor)
  return (
    <div className={estilos.sessao}>
      {logado ? (
        <Link className={estilos.botaoAzul} href="/app">
          {rotulosDoSite.minha_conta}
        </Link>
      ) : (
        <>
          <Link className={estilos.botaoClaro} href="/entrar">
            {rotulosDoSite.entrar}
          </Link>
          <Link className={estilos.botaoAzul} href="/cadastro">
            {rotulosDoSite.cadastrar}
          </Link>
        </>
      )}
    </div>
  )
}
