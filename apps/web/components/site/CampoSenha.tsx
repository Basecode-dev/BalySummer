'use client'

import { useState } from 'react'
import { rotulosDoSite } from '@/lib/mensagens'
import { forcaDaSenha, mostraAvisoDeSenhaAceita } from '@/lib/validacao/cadastro'
import { ax } from './estilos.ts'

/**
 * Campo de senha do colega (`.entrada-senha` com o botão "Mostrar" e, na senha nova, o medidor de 4 barras), com o
 * nível também em texto para o leitor de tela. Colar permitido. O erro vem do servidor ou da pré-validação, ligado por
 * `aria-describedby`. Com a regra cumprida e o medidor fora do verde, o aviso de que a senha já pode ser usada aparece
 * no lugar da dica (ou numa linha própria, onde não há dica; só quando vale, porque o `.campo` é um grid com espaço
 * entre as linhas e uma linha vazia mudaria o desenho).
 */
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
  readonly placeholder?: string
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
  placeholder,
}: PropsCampoSenha) {
  const [visivel, setVisivel] = useState(false)
  const id = `campo-${nome}`
  const temErro = erro !== undefined && erro !== ''
  const nivel = forcaDaSenha(valor)
  const avisoDeAceita = comMedidor && mostraAvisoDeSenhaAceita(nivel)
  // Enquanto vale, o aviso ocupa o lugar da dica da regra (já cumprida): uma linha a menos no celular.
  const textoDaDica = avisoDeAceita ? rotulosDoSite.senha_ja_aceita : dica
  const descritores = [textoDaDica === undefined ? null : `${id}-dica`, temErro ? `${id}-erro` : null]
    .filter((d) => d !== null)
    .join(' ')

  return (
    <div className={ax(temErro ? 'campo campo--erro' : 'campo')}>
      <label htmlFor={id}>{rotulo}</label>
      <div className={ax('entrada-senha')}>
        <input
          className={ax('entrada')}
          id={id}
          name={nome}
          type={visivel ? 'text' : 'password'}
          placeholder={placeholder}
          autoComplete={autoComplete}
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
          className={ax('entrada-senha__ver')}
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
          <div className={ax('medidor')} data-nivel={nivel} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="sr-only" aria-live="polite">
            {avisoDeAceita
              ? `${rotulosDoSite.forca_da_senha[nivel]}. ${rotulosDoSite.senha_ja_aceita}`
              : rotulosDoSite.forca_da_senha[nivel]}
          </span>
        </>
      ) : null}
      {textoDaDica === undefined ? null : (
        <span id={`${id}-dica`} className={ax('campo__dica')}>
          {textoDaDica}
        </span>
      )}
      {temErro ? (
        <span id={`${id}-erro`} className={ax('campo__erro')}>
          {erro}
        </span>
      ) : null}
    </div>
  )
}
