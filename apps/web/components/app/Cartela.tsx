import { classes } from '@/components/ui/classes'
import {
  acumuladoNaCartela,
  estadoDoSelo,
  FAIXAS_DO_REGULAMENTO,
  seloDeFaixa,
  TETO_DE_PONTOS,
} from '@/lib/cartela/faixas'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './app.module.css'

const SELOS = Array.from({ length: TETO_DE_PONTOS }, (_, i) => i + 1)

const CLASSE_DO_ESTADO = { ok: estilos.seloOk, analise: estilos.seloAnalise, vazio: undefined } as const

/**
 * A cartela de 200 selos (A5, regulamento 6.6): validados até o acumulado, em análise depois deles, o resto a
 * conquistar; as faixas com borda. Estados por classe CSS; o leitor de tela recebe o resumo em `aria-label`.
 */
export function Cartela({
  acumulado,
  emAnalise,
  faixas = FAIXAS_DO_REGULAMENTO,
}: {
  readonly acumulado: number
  readonly emAnalise: number
  readonly faixas?: readonly number[]
}) {
  const validados = acumuladoNaCartela(acumulado)
  const analise = Math.max(0, Math.min(emAnalise, TETO_DE_PONTOS - validados))
  return (
    <section className={estilos.cartao} aria-labelledby="cartela-titulo">
      <div className={classes(estilos.linha, estilos.entre)}>
        <h2 id="cartela-titulo">{preencher(r.cartela_titulo, { teto: TETO_DE_PONTOS })}</h2>
        <span className={classes(estilos.mini, estilos.suave)}>{r.cartela_dica}</span>
      </div>
      <div role="img" aria-label={preencher(r.cartela_aria, { acumulado: validados, analise, teto: TETO_DE_PONTOS })}>
        <ol className={estilos.cartela} aria-hidden="true">
          {SELOS.map((i) => (
            <li
              key={i}
              className={classes(
                estilos.selo,
                CLASSE_DO_ESTADO[estadoDoSelo(i, validados, analise)],
                seloDeFaixa(i, faixas) && estilos.seloFaixa,
              )}
            />
          ))}
        </ol>
      </div>
      <ul className={estilos.legenda}>
        <li>
          <i className={classes(estilos.selo, estilos.seloOk)} />
          {r.legenda_ok}
        </li>
        <li>
          <i className={classes(estilos.selo, estilos.seloAnalise)} />
          {r.legenda_analise}
        </li>
        <li>
          <i className={estilos.selo} />
          {r.legenda_vazio}
        </li>
        <li>
          <i className={classes(estilos.selo, estilos.seloFaixa)} />
          {r.legenda_faixa}
        </li>
      </ul>
    </section>
  )
}
