import { cx } from './estilos.ts'

/**
 * Fileira com os ícones de verão (arte do colega, `/img/fileira.svg`), em loop; some para o leitor de tela.
 * `naCarga`: a fileira que já está na tela ao abrir a página entra com a animação de CSS (no início, com 1 s de atraso,
 * como no colega; na página de prêmios, sem atraso: `atrasoNaCarga={false}`).
 */
export function Fileira({
  naCarga = false,
  atrasoNaCarga = true,
}: {
  readonly naCarga?: boolean
  readonly atrasoNaCarga?: boolean
}) {
  if (naCarga) {
    return (
      <div className={cx('fileira naCarga')} aria-hidden="true">
        <div className={cx(atrasoNaCarga ? 'atraso-100' : '')} data-anima="direita">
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
