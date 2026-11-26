import type { CSSProperties } from 'react'
import { dataDoDia } from '@/components/app/datas'
import { numero } from '@/lib/equipe/datas'
import {
  descreverSeries,
  diaMesDoDia,
  escala,
  indicesDosRotulos,
  pontosDaLinha,
  posicao,
  posicaoX,
  rotulosDoEixo,
  temDados,
  textoDaArea,
  textoDosPontos,
} from '@/lib/equipe/graficos'
import { Legenda, SemDados, TabelaOculta } from './Apoio.tsx'
import { gx } from './classes.ts'

export interface SerieDaLinha {
  readonly nome: string
  readonly cor: string
  readonly valores: readonly number[]
}

/** O rótulo do eixo x: o primeiro encosta à esquerda, o último à direita, os do meio centralizados no ponto. */
function estiloDoRotuloX(i: number, total: number): CSSProperties {
  const left = `${String(posicaoX(i, total))}%`
  if (total > 1 && i === 0) return { left }
  if (total > 1 && i === total - 1) return { left, transform: 'translateX(-100%)' }
  return { left, transform: 'translateX(-50%)' }
}

/**
 * Linhas por dia (S-18: a série da campanha, de até 201 dias, do mais antigo para hoje), em SVG sem biblioteca: um eixo só, máximo
 * "redondo", grade fina, linhas de 2 px com o ponto do último dia, legenda com duas séries ou mais (uma série só:
 * o título diz o que é, e a área sob a linha ganha um véu da cor). Passar o mouse num dia mostra todas as séries
 * daquele dia; o leitor de tela recebe o resumo (período, total e pico) e a tabela com todos os dias.
 */
export function GraficoDeLinhas({
  titulo,
  dias,
  series,
  baixo = false,
}: {
  readonly titulo: string
  readonly dias: readonly string[]
  readonly series: readonly SerieDaLinha[]
  readonly baixo?: boolean
}) {
  const todos = series.flatMap((s) => s.valores)
  if (dias.length === 0 || !temDados(todos)) return <SemDados />

  const { maximo, marcas } = escala(Math.max(...todos))
  const rotulosY = rotulosDoEixo(marcas)
  const total = dias.length
  const faixa = total <= 1 ? 100 : 100 / (total - 1)
  const linhas = series.map((s) => ({ ...s, pontos: pontosDaLinha(s.valores, maximo) }))
  const unica = linhas.length === 1 ? linhas[0] : undefined
  const textoDoDia = (i: number) =>
    `${diaMesDoDia(dias[i] ?? '')}: ${series.map((s) => `${s.nome} ${numero(s.valores[i] ?? 0)}`).join(' · ')}`

  return (
    <figure className={gx('figura')}>
      {unica === undefined ? <Legenda itens={series} forma="linha" /> : null}
      <div
        className={gx('grafico', baixo && 'grafico--baixo')}
        role="img"
        aria-label={`${titulo}. ${descreverSeries(dias, series)}`}
      >
        <div className={gx('eixo-y')}>
          {marcas.map((marca, i) => (
            <span key={marca} style={{ top: `${String(100 - posicao(marca, maximo))}%` }}>
              {rotulosY[i]}
            </span>
          ))}
        </div>
        <div className={gx('plot')}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            {marcas.map((marca) => {
              const y = 100 - posicao(marca, maximo)
              return (
                <line
                  key={marca}
                  className={gx('grade')}
                  x1={0}
                  x2={100}
                  y1={y}
                  y2={y}
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}
            {unica === undefined ? null : (
              <polygon points={textoDaArea(unica.pontos)} style={{ fill: unica.cor, fillOpacity: 0.1 }} />
            )}
            {linhas.map((linha) => (
              <polyline
                key={linha.nome}
                points={textoDosPontos(linha.pontos)}
                fill="none"
                style={{ stroke: linha.cor }}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {dias.map((dia, i) => {
              const centro = posicaoX(i, total)
              const inicio = Math.max(0, centro - faixa / 2)
              const fim = Math.min(100, centro + faixa / 2)
              return (
                <rect key={dia} className={gx('alvo')} x={inicio} y={0} width={fim - inicio} height={100}>
                  <title>{textoDoDia(i)}</title>
                </rect>
              )
            })}
          </svg>
          {linhas.map((linha) => {
            const fim = linha.pontos.at(-1)
            return fim === undefined ? null : (
              <span
                key={linha.nome}
                className={gx('ponto')}
                style={{ left: `${String(fim.x)}%`, top: `${String(fim.y)}%`, background: linha.cor }}
              />
            )
          })}
        </div>
        <div className={gx('eixo-x')}>
          {indicesDosRotulos(total).map((i) => (
            <span key={i} style={estiloDoRotuloX(i, total)}>
              {diaMesDoDia(dias[i] ?? '')}
            </span>
          ))}
        </div>
      </div>
      <TabelaOculta
        legenda={titulo}
        colunas={['Dia', ...series.map((s) => s.nome)]}
        linhas={dias.map((dia, i) => [dataDoDia(dia), ...series.map((s) => numero(s.valores[i] ?? 0))])}
      />
    </figure>
  )
}
