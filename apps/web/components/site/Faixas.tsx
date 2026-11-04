import { classes } from '@/components/ui/classes'
import { ARTES_DOS_BRINDES, FAIXAS } from './conteudo.ts'
import estilos from './site.module.css'

/**
 * As 8 faixas e brindes **como no regulamento** (cláusula 8.2 e Anexo II). Sem estoque, sem "esgotado", sem cor por
 * faixa. `comFoto`: a página de brindes mostra a arte de cada um (meramente ilustrativa, `alt` vazio: o texto ao
 * lado já diz o brinde).
 */
const CORES = [estilos.cartaRoxa, estilos.cartaLaranja, estilos.cartaAzul, estilos.cartaVerde] as const

export function Faixas({ comFoto = false }: { readonly comFoto?: boolean }) {
  return (
    <ol className={classes(estilos.cartas, comFoto && estilos.cartasComFoto)}>
      {FAIXAS.map((faixa, i) => {
        const arte = ARTES_DOS_BRINDES[faixa.arte]
        return (
          <li key={faixa.pontos} className={classes(estilos.carta, CORES[i % CORES.length])}>
            <p className={estilos.cartaPontos}>
              <span className={estilos.cartaNumero}>{faixa.pontos}</span> pontos
            </p>
            {comFoto ? (
              <img
                className={estilos.cartaFoto}
                src={arte.src}
                width={arte.largura}
                height={arte.altura}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ) : null}
            <p className={estilos.cartaBrinde}>{faixa.brinde}</p>
          </li>
        )
      })}
    </ol>
  )
}
