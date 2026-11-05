import type { InputHTMLAttributes } from 'react'
import { ax } from './estilos.ts'

/**
 * Campo das telas de conta, com a marcação do colega (`.campo` > label, `.entrada`, `.campo__dica`, `.campo__erro`;
 * com erro, `.campo--erro`). Acessibilidade do `Campo` da base: rótulo ligado, dica e erro por `aria-describedby`,
 * `aria-invalid`, `autoComplete` obrigatório, colar permitido.
 */
type AtributosDoInput = InputHTMLAttributes<HTMLInputElement>

export interface PropsCampoDoSite extends Omit<
  AtributosDoInput,
  'id' | 'name' | 'type' | 'className' | 'autoComplete' | 'aria-invalid' | 'aria-describedby'
> {
  readonly rotulo: string
  readonly nome: string
  readonly autoComplete: NonNullable<AtributosDoInput['autoComplete']>
  readonly tipo?: 'text' | 'email' | 'tel'
  readonly dica?: string
  readonly erro?: string | null | undefined
  /** Campo do código de 10 números (`.entrada--codigo`). */
  readonly codigo?: boolean
  /** No campo do código do colega, o erro vem antes da dica. */
  readonly erroAntesDaDica?: boolean
}

export function CampoDoSite({
  rotulo,
  nome,
  autoComplete,
  tipo = 'text',
  dica,
  erro,
  codigo = false,
  erroAntesDaDica = false,
  ...resto
}: PropsCampoDoSite) {
  const id = `campo-${nome}`
  const temErro = erro !== undefined && erro !== null && erro !== ''
  const temDica = dica !== undefined && dica !== ''
  const descritores = [temDica ? `${id}-dica` : null, temErro ? `${id}-erro` : null].filter((d) => d !== null).join(' ')
  const textoDaDica = temDica ? (
    <span id={`${id}-dica`} className={ax('campo__dica')}>
      {dica}
    </span>
  ) : null
  const textoDoErro = temErro ? (
    <span id={`${id}-erro`} className={ax('campo__erro')}>
      {erro}
    </span>
  ) : null

  return (
    <div className={ax(temErro ? 'campo campo--erro' : 'campo')}>
      <label htmlFor={id}>{rotulo}</label>
      <input
        {...resto}
        className={ax(codigo ? 'entrada entrada--codigo' : 'entrada')}
        id={id}
        name={nome}
        type={tipo}
        autoComplete={autoComplete}
        aria-invalid={temErro ? true : undefined}
        aria-describedby={descritores === '' ? undefined : descritores}
      />
      {erroAntesDaDica ? textoDoErro : textoDaDica}
      {erroAntesDaDica ? textoDaDica : textoDoErro}
    </div>
  )
}
