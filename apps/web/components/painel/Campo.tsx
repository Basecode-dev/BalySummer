import type { InputHTMLAttributes } from 'react'
import { px } from './colega.ts'

/** O campo do colega (`.campo` + `.entrada`), com o erro embaixo (`.campo__erro`) e a dica opcional (`small`). */
export function Campo({
  id,
  rotulo,
  erro,
  dica,
  ...entrada
}: {
  readonly id: string
  readonly rotulo: string
  readonly erro: string | null
  readonly dica?: string
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={px('campo', erro !== null && 'campo--erro')}>
      <label htmlFor={id}>{rotulo}</label>
      <input
        className={px('entrada')}
        id={id}
        aria-invalid={erro === null ? undefined : true}
        aria-describedby={erro === null ? undefined : `${id}-erro`}
        {...entrada}
      />
      {dica === undefined ? null : <small>{dica}</small>}
      {erro === null ? null : (
        <p className={px('campo__erro')} id={`${id}-erro`}>
          {erro}
        </p>
      )}
    </div>
  )
}
