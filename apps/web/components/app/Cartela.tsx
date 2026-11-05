import type { CSSProperties } from 'react'
import {
  acumuladoNaCartela,
  estadoDoSelo,
  FAIXAS_DO_REGULAMENTO,
  seloDeFaixa,
  TETO_DE_PONTOS,
} from '@/lib/cartela/faixas'
import { cx } from './colega.ts'

/** Teto da cartela desenhada: o do servidor (`max_pontos_cpf`, 200 no regulamento), limitado a 1.000 selos. */
function selosAte(teto: number): number[] {
  const n = Number.isInteger(teto) && teto > 0 ? Math.min(teto, 1000) : TETO_DE_PONTOS
  return Array.from({ length: n }, (_, i) => i + 1)
}

const CLASSE_DO_ESTADO = { ok: 'selo--ok', analise: 'selo--analise', vazio: '' } as const

/**
 * A cartela de selos do `app.html` do colega (A5, regulamento 6.6: 200): validados até o acumulado, em análise depois
 * deles, o resto vazio; as faixas com a borda laranja (`selo--meta`). O leitor de tela recebe o resumo em `aria-label`.
 */
export function Cartela({
  acumulado,
  emAnalise,
  teto = TETO_DE_PONTOS,
  faixas = FAIXAS_DO_REGULAMENTO,
}: {
  readonly acumulado: number
  readonly emAnalise: number
  readonly teto?: number
  readonly faixas?: readonly number[]
}) {
  const selos = selosAte(teto)
  const total = selos.length
  const validados = acumuladoNaCartela(acumulado, total)
  const analise = Math.max(0, Math.min(emAnalise, total - validados))
  return (
    <section className={cx('cartao pilha')} style={{ '--g': '14px' } as CSSProperties} aria-labelledby="t-cartela">
      <div className={cx('linha entre')}>
        <h2 id="t-cartela">Cartela de {total} selos</h2>
        <span className={cx('mini suave')}>Cada ponto validado vale um selo</span>
      </div>
      <div
        className={cx('cartela')}
        role="img"
        aria-label={`Cartela: ${String(validados)} selos validados e ${String(analise)} em análise, de ${String(total)}`}
      >
        {selos.map((i) => {
          const meta = seloDeFaixa(i, faixas)
          return (
            <span
              key={i}
              className={cx('selo', CLASSE_DO_ESTADO[estadoDoSelo(i, validados, analise, total)], meta && 'selo--meta')}
              title={meta ? `Faixa de prêmio: ${String(i)} pontos` : undefined}
            />
          )
        })}
      </div>
      <div className={cx('legenda')}>
        <span>
          <i className={cx('selo selo--ok')} />
          Validado
        </span>
        <span>
          <i className={cx('selo selo--analise')} />
          Em análise
        </span>
        <span>
          <i className={cx('selo')} />
          Vazio
        </span>
        <span>
          <i className={cx('selo selo--meta')} />
          Faixa de recompensa
        </span>
      </div>
      <p className={cx('mini suave')}>Desbloquear uma recompensa não desconta pontos: a cartela só enche.</p>
    </section>
  )
}
