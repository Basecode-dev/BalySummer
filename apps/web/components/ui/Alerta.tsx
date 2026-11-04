import type { ReactNode } from 'react'
import { classes } from './classes.ts'
import estilos from './ui.module.css'

export type TipoDoAlerta = 'info' | 'ok' | 'erro' | 'atencao'

export interface PropsAlerta {
  readonly tipo?: TipoDoAlerta
  readonly titulo?: string
  readonly children: ReactNode
}

/**
 * Aviso em bloco. Erro é anunciado na hora (`role="alert"`); os outros, com educação (`role="status"`). O texto vem
 * sempre de `mensagem(codigo)` ou dos rótulos do front: nunca de exceção ou do banco.
 */
export function Alerta({ tipo = 'info', titulo, children }: PropsAlerta) {
  return (
    <div
      role={tipo === 'erro' ? 'alert' : 'status'}
      className={classes(
        estilos.alerta,
        tipo === 'ok' && estilos.ok,
        tipo === 'erro' && estilos.erro,
        tipo === 'atencao' && estilos.atencao,
      )}
    >
      {titulo === undefined ? null : <p className={estilos.alertaTitulo}>{titulo}</p>}
      <div>{children}</div>
    </div>
  )
}
