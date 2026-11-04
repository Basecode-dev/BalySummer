import type { InputHTMLAttributes } from 'react'
import estilos from './ui.module.css'

/**
 * Campo de formulário: rótulo sempre visível (`<label for>`), dica e erro ligados por `aria-describedby`, erro com
 * `aria-invalid`. O `autoComplete` é **obrigatório** (WCAG 1.3.5 e gerenciadores de senha): `email`, `new-password`,
 * `current-password`, `one-time-code`, `tel-national`, `bday`, `postal-code`… ou `off` de propósito. Nunca bloqueie
 * o colar (WCAG 3.3.8).
 */
type AtributosDoInput = InputHTMLAttributes<HTMLInputElement>

export type TipoDoCampo = 'text' | 'email' | 'password' | 'tel' | 'date' | 'number' | 'search'

export interface PropsCampo extends Omit<
  AtributosDoInput,
  'id' | 'name' | 'type' | 'className' | 'autoComplete' | 'aria-invalid' | 'aria-describedby'
> {
  readonly rotulo: string
  /** O `name` do campo (chave no `FormData` e no `campos` do erro). */
  readonly nome: string
  readonly autoComplete: NonNullable<AtributosDoInput['autoComplete']>
  readonly tipo?: TipoDoCampo
  /** Padrão: `campo-<nome>`. */
  readonly id?: string
  /** O texto do erro deste campo (o `mensagem` de `campos[nome]`). */
  readonly erro?: string | null
  readonly dica?: string
  /** Mostra "(opcional)" no rótulo. */
  readonly opcional?: boolean
}

export function Campo({
  rotulo,
  nome,
  autoComplete,
  tipo = 'text',
  id,
  erro,
  dica,
  opcional = false,
  ...resto
}: PropsCampo) {
  const idDoCampo = id ?? `campo-${nome}`
  const idDaDica = `${idDoCampo}-dica`
  const idDoErro = `${idDoCampo}-erro`
  const temErro = erro !== undefined && erro !== null && erro !== ''
  const temDica = dica !== undefined && dica !== ''
  const descritores = [temDica ? idDaDica : null, temErro ? idDoErro : null].filter((d) => d !== null).join(' ')

  return (
    <div className={estilos.campo}>
      <label htmlFor={idDoCampo} className={estilos.rotulo}>
        {rotulo}
        {opcional ? <span className={estilos.opcional}> (opcional)</span> : null}
      </label>
      {temDica ? (
        <p id={idDaDica} className={estilos.dica}>
          {dica}
        </p>
      ) : null}
      <input
        {...resto}
        id={idDoCampo}
        name={nome}
        type={tipo}
        autoComplete={autoComplete}
        className={estilos.entrada}
        aria-invalid={temErro ? true : undefined}
        aria-describedby={descritores === '' ? undefined : descritores}
      />
      {temErro ? (
        <p id={idDoErro} className={estilos.erroDoCampo}>
          {erro}
        </p>
      ) : null}
    </div>
  )
}
