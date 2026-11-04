import estilos from './site.module.css'

/** Faixa decorativa com os ícones de verão da arte (`/img/fileira.svg`); some para o leitor de tela. */
export function Fileira() {
  return (
    <div className={estilos.fileira} aria-hidden="true">
      <div className={estilos.fileiraTrilho} />
    </div>
  )
}
