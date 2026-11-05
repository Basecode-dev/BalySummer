import { cx } from './estilos.ts'

/**
 * Fileira com os ícones de verão (arte do colega, `/img/fileira.svg`), em loop; some para o leitor de tela.
 * `naCarga`: a 1ª fileira, já na tela ao abrir o início, entra com a animação de CSS (no colega, com 1 s de atraso).
 */
export function Fileira({ naCarga = false }: { readonly naCarga?: boolean }) {
  if (naCarga) {
    return (
      <div className={cx('fileira naCarga')} aria-hidden="true">
        <div className={cx('atraso-100')} data-anima="direita">
          <div className={cx('fileira__trilho')} />
        </div>
      </div>
    )
  }
  return (
    <div className={cx('fileira')} aria-hidden="true" data-grupo>
      <div data-anima="direita">
        <div className={cx('fileira__trilho')} />
      </div>
    </div>
  )
}
