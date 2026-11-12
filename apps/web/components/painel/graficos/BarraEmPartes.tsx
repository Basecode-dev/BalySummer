import { px } from '@/components/painel/colega'
import { numero } from '@/lib/equipe/datas'
import { porcentagem, temDados, textoPorcento } from '@/lib/equipe/graficos'
import { Legenda, SemDados } from './Apoio.tsx'
import { gx } from './classes.ts'

export interface ParteDaBarra {
  readonly chave: string
  readonly nome: string
  readonly valor: number
  readonly cor: string
  /** A cor do texto dentro do bloco, pela luminosidade da cor: clara (branco) ou escura (a tinta). */
  readonly tinta: 'clara' | 'escura'
}

/** Abaixo disto (em % da barra), o bloco é estreito demais para a parte escrita dentro: ela fica na legenda e na dica. */
const LARGURA_PARA_ROTULO = 25

/**
 * Um todo dividido em partes (ex.: NFC-e × NF-e): blocos proporcionais com 2 px entre eles e a parte de cada um
 * escrita dentro quando cabe; a legenda dá os nomes e a linha de baixo, as contagens. Parte zero não desenha nada.
 */
export function BarraEmPartes({
  titulo,
  partes,
  unidade,
}: {
  readonly titulo: string
  readonly partes: readonly ParteDaBarra[]
  readonly unidade: string
}) {
  if (!temDados(partes.map((p) => p.valor))) return <SemDados />

  const total = partes.reduce((soma, p) => soma + Math.max(0, p.valor), 0)
  const comParte = partes.map((p) => ({ ...p, pct: porcentagem(p.valor, total) ?? 0 }))
  const descricao = comParte.map((p) => `${p.nome}: ${numero(p.valor)} (${textoPorcento(p.pct)})`).join('; ')

  return (
    <figure className={gx('figura')}>
      <Legenda itens={partes} forma="bloco" />
      <div className={gx('partes')} role="img" aria-label={`${titulo}. ${descricao}.`}>
        {comParte.map((p) =>
          p.valor <= 0 ? null : (
            <span
              key={p.chave}
              title={`${p.nome}: ${numero(p.valor)} ${unidade} (${textoPorcento(p.pct)})`}
              style={{
                flex: `${String(p.valor)} 1 0`,
                background: p.cor,
                color: p.tinta === 'clara' ? '#fff' : 'var(--tinta)',
              }}
            >
              {p.pct >= LARGURA_PARA_ROTULO ? textoPorcento(p.pct) : null}
            </span>
          ),
        )}
      </div>
      <p className={px('mini suave')}>
        {comParte.map((p) => `${p.nome}: ${numero(p.valor)} ${unidade} (${textoPorcento(p.pct)})`).join(' · ')}
      </p>
    </figure>
  )
}
