import { classes } from '@/components/ui/classes'
import { ARTES_DOS_BRINDES, FAIXAS } from './conteudo.ts'
import type { EspecificacaoDoBrinde } from './especificacoes.ts'
import estilos from './site.module.css'

/**
 * As 8 faixas e brindes **como no regulamento** (cláusula 8.2 e Anexo II). Sem estoque, sem "esgotado", sem cor por
 * faixa. `comFoto`: a página de brindes mostra a arte de cada um (meramente ilustrativa, `alt` vazio: o texto ao
 * lado já diz o brinde). `especificacoes` (brindes_especificacao): por pontos da faixa, o que vem no brinde e a foto
 * que o administrador cadastrou no painel; a foto do banco substitui a arte e a descrição aparece abaixo do brinde.
 * O nome do brinde continua o do regulamento.
 */
const CORES = [estilos.cartaRoxa, estilos.cartaLaranja, estilos.cartaAzul, estilos.cartaVerde] as const

export interface PropsFaixas {
  readonly comFoto?: boolean
  readonly especificacoes?: ReadonlyMap<number, EspecificacaoDoBrinde>
}

export function Faixas({ comFoto = false, especificacoes }: PropsFaixas) {
  return (
    <ol className={classes(estilos.cartas, comFoto && estilos.cartasComFoto)}>
      {FAIXAS.map((faixa, i) => {
        const arte = ARTES_DOS_BRINDES[faixa.arte]
        const especificacao = especificacoes?.get(faixa.pontos)
        const fotoDoBanco = especificacao?.imagemUrl ?? null
        return (
          <li key={faixa.pontos} className={classes(estilos.carta, CORES[i % CORES.length])}>
            <p className={estilos.cartaPontos}>
              <span className={estilos.cartaNumero}>{faixa.pontos}</span> pontos
            </p>
            {!comFoto ? null : fotoDoBanco === null ? (
              <img
                className={estilos.cartaFoto}
                src={arte.src}
                width={arte.largura}
                height={arte.altura}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ) : (
              <img
                className={estilos.cartaFoto}
                src={fotoDoBanco}
                height={140}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            )}
            <p className={estilos.cartaBrinde}>{faixa.brinde}</p>
            {especificacao?.descricao === undefined || especificacao.descricao === null ? null : (
              <p className={estilos.cartaDescricao}>{especificacao.descricao}</p>
            )}
          </li>
        )
      })}
    </ol>
  )
}
