import { rotulosDaBase } from '@/lib/mensagens'
import { classes } from './classes.ts'
import estilos from './ui.module.css'

export interface PropsCarregando {
  /** Texto para o leitor de tela (padrão "Carregando…"). */
  readonly rotulo?: string
  /** Mostra o texto ao lado da roda (por padrão, só o leitor de tela o lê). */
  readonly visivel?: boolean
}

/** Indicador de espera, anunciado pelo leitor de tela (`role="status"`); a roda para com `prefers-reduced-motion`. */
export function Carregando({ rotulo = rotulosDaBase.carregando, visivel = false }: PropsCarregando) {
  return (
    <span className={estilos.carregando} role="status">
      <span className={estilos.roda} aria-hidden="true" />
      <span className={classes(!visivel && 'sr-only')}>{rotulo}</span>
    </span>
  )
}
