import { cx } from '@/components/app/colega'

/** Enquanto a página de `/app` carrega: o aviso de carregamento no estilo do colega, dentro da moldura. */
export default function CarregandoArea() {
  return (
    <p className={cx('peq suave')} role="status">
      Carregando…
    </p>
  )
}
