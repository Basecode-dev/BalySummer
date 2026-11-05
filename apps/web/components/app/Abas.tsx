'use client'

import { useEffect, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

/**
 * As abas do colega (`.abas-sec`, `role="tablist"`): o botão da aba escolhida tem `aria-selected="true"` e só o painel
 * dela aparece. Como no mockup, o endereço com `#nome` abre direto a aba (ex.: `/app/historico#recompensas`). As
 * classes vêm do módulo de quem usa (área do participante ou painel).
 */

export interface Aba {
  readonly nome: string
  readonly rotulo: string
  readonly conteudo: ReactNode
}

export function Abas({
  abas,
  classes,
  estiloDoPainel,
  classeDoEscopo,
  estiloDoEscopo,
}: {
  readonly abas: readonly Aba[]
  readonly classes: { readonly lista: string; readonly painel: string }
  readonly estiloDoPainel?: CSSProperties
  readonly classeDoEscopo: string
  readonly estiloDoEscopo?: CSSProperties
}) {
  const [atual, setAtual] = useState(abas[0]?.nome ?? '')
  const nomes = abas.map((a) => a.nome).join(' ')

  useEffect(() => {
    const deHash = () => {
      const nome = window.location.hash.slice(1)
      if (nome !== '' && nomes.split(' ').includes(nome)) setAtual(nome)
    }
    deHash()
    window.addEventListener('hashchange', deHash)
    return () => {
      window.removeEventListener('hashchange', deHash)
    }
  }, [nomes])

  return (
    <div className={classeDoEscopo} style={estiloDoEscopo}>
      <div className={classes.lista} role="tablist">
        {abas.map((a) => (
          <button
            key={a.nome}
            role="tab"
            type="button"
            id={`aba-${a.nome}`}
            aria-selected={a.nome === atual}
            aria-controls={`painel-${a.nome}`}
            onClick={() => {
              setAtual(a.nome)
            }}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
      {abas.map((a) => (
        <div
          key={a.nome}
          id={`painel-${a.nome}`}
          className={classes.painel}
          style={estiloDoPainel}
          role="tabpanel"
          aria-labelledby={`aba-${a.nome}`}
          hidden={a.nome !== atual}
        >
          {a.conteudo}
        </div>
      ))}
    </div>
  )
}
