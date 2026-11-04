import { classes } from '@/components/ui/classes'
import { montarFaixas, proximaFaixa } from '@/lib/cartela/faixas'
import type { FaixaDoServidor } from '@/lib/cartela/faixas'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './app.module.css'

/**
 * As faixas de brindes (regulamento 8.2): cada faixa com "Faixa atingida" ou "Faltam N", pelo acumulado (até o teto).
 * Fase 1: as 8 faixas do regulamento, sem nome. Fase 2 (S-09, R2 item 4): recebe `faixas` da `cartela` nova (nome do
 * brinde e o estado da concessão), sem mudar o componente de quem usa.
 */
export function Faixas({
  acumulado,
  faixas,
}: {
  readonly acumulado: number
  readonly faixas?: readonly FaixaDoServidor[] | null
}) {
  const lista = montarFaixas(acumulado, faixas)
  const proxima = proximaFaixa(lista)
  return (
    <section className={estilos.cartao} aria-labelledby="faixas-titulo">
      <div className={classes(estilos.linha, estilos.entre)}>
        <h2 id="faixas-titulo">{r.faixas_titulo}</h2>
        <span className={classes(estilos.mini, estilos.suave)}>
          {proxima === null ? r.faixa_todas : preencher(r.faixa_proxima, { n: proxima.pontos })}
        </span>
      </div>
      <p className={classes(estilos.peq, estilos.suave)}>{r.faixas_dica}</p>
      <ol className={estilos.faixas}>
        {lista.map((f) => (
          <li key={f.chave} className={classes(estilos.faixa, f.atingida && estilos.faixaAtingida)}>
            <span className={estilos.faixaPontos}>{f.pontos}</span>
            <span>
              <b>{f.nome ?? preencher(r.faixa_pontos, { n: f.pontos })}</b>
              {f.nome === null ? null : (
                <span className={classes(estilos.mini, estilos.suave)}>
                  {' '}
                  · {preencher(r.faixa_pontos, { n: f.pontos })}
                </span>
              )}
            </span>
            {f.atingida ? (
              <span className={classes(estilos.status, estilos.statusOk)}>{r.faixa_atingida}</span>
            ) : (
              <span className={classes(estilos.mini, estilos.suave)}>{preencher(r.faixa_faltam, { n: f.faltam })}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
