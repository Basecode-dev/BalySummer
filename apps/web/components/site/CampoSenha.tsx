'use client'

import { useState } from 'react'
import ui from '@/components/ui/ui.module.css'
import { classes } from '@/components/ui/classes'
import { rotulosDoSite } from '@/lib/mensagens'
import { forcaDaSenha } from '@/lib/validacao/cadastro'
import estilos from './acesso.module.css'

/**
 * Campo de senha com "Mostrar" (alvo de 44 px; colar permitido) e, na senha nova, o medidor de 4 barras do protótipo
 * com o nível em texto para o leitor de tela. O erro vem do servidor ou da pré-validação, ligado por
 * `aria-describedby`.
 */
const NIVEIS = [undefined, estilos.nivel1, estilos.nivel2, estilos.nivel3, estilos.nivel4] as const

export interface PropsCampoSenha {
  readonly rotulo: string
  readonly nome: string
  readonly autoComplete: 'current-password' | 'new-password'
  readonly valor: string
  readonly aoMudar: (valor: string) => void
  readonly aoSair?: () => void
  readonly erro?: string | undefined
  readonly comMedidor?: boolean
  readonly dica?: string
}

export function CampoSenha({
  rotulo,
  nome,
  autoComplete,
  valor,
  aoMudar,
  aoSair,
  erro,
  comMedidor = false,
  dica,
}: PropsCampoSenha) {
  const [visivel, setVisivel] = useState(false)
  const id = `campo-${nome}`
  const temErro = erro !== undefined && erro !== ''
  const nivel = forcaDaSenha(valor)
  const descritores = [dica === undefined ? null : `${id}-dica`, temErro ? `${id}-erro` : null]
    .filter((d) => d !== null)
    .join(' ')

  return (
    <div className={ui.campo}>
      <label htmlFor={id} className={ui.rotulo}>
        {rotulo}
      </label>
      <div className={estilos.senha}>
        <input
          id={id}
          name={nome}
          type={visivel ? 'text' : 'password'}
          autoComplete={autoComplete}
          className={ui.entrada}
          value={valor}
          onChange={(e) => {
            aoMudar(e.target.value)
          }}
          onBlur={aoSair}
          aria-invalid={temErro ? true : undefined}
          aria-describedby={descritores === '' ? undefined : descritores}
        />
        <button
          type="button"
          className={estilos.mostrar}
          aria-pressed={visivel}
          aria-controls={id}
          onClick={() => {
            setVisivel((v) => !v)
          }}
        >
          {visivel ? rotulosDoSite.ocultar_senha : rotulosDoSite.mostrar_senha}
        </button>
      </div>
      {comMedidor ? (
        <>
          <div className={classes(estilos.medidor, NIVEIS[nivel])} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="sr-only" aria-live="polite">
            {rotulosDoSite.forca_da_senha[nivel]}
          </span>
        </>
      ) : null}
      {dica === undefined ? null : (
        <p id={`${id}-dica`} className={ui.dica}>
          {dica}
        </p>
      )}
      {temErro ? (
        <p id={`${id}-erro`} className={ui.erroDoCampo}>
          {erro}
        </p>
      ) : null}
    </div>
  )
}
