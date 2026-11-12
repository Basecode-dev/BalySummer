import { numero } from '@/lib/equipe/datas'
import { escala, indicesDosRotulos, posicao, rotulosDoEixo, temDados } from '@/lib/equipe/graficos'
import { SemDados, TabelaOculta } from './Apoio.tsx'
import { COR, gx } from './classes.ts'

export interface ItemDaColuna {
  readonly chave: string
  /** O nome por extenso (dica e tabela), ex.: "14h". */
  readonly rotulo: string
  readonly valor: number
}

/**
 * Colunas de uma série só (ex.: cupons por hora do dia, 0 a 23 h): eixo com máximo "redondo", grade fina em SVG e
 * colunas de no máximo 24 px com a ponta arredondada. O eixo x mostra só alguns rótulos (todos embolam no celular);
 * passar o mouse numa coluna mostra o valor, e o leitor de tela recebe o resumo e a tabela completa.
 */
export function Colunas({
  titulo,
  itens,
  unidade,
  nomeDoItem,
  rotulosX,
}: {
  readonly titulo: string
  readonly itens: readonly ItemDaColuna[]
  /** "cupons": o que a coluna conta (na dica e no resumo). */
  readonly unidade: string
  /** O cabeçalho da primeira coluna da tabela para leitor de tela (ex.: "Hora"). */
  readonly nomeDoItem: string
  /** Quais colunas ganham rótulo no eixo x (sem isso, até 5 espalhadas). */
  readonly rotulosX?: readonly number[]
}) {
  const valores = itens.map((item) => item.valor)
  if (!temDados(valores)) return <SemDados />

  const { maximo, marcas } = escala(Math.max(...valores))
  const rotulosY = rotulosDoEixo(marcas)
  const total = itens.length
  const pico = itens.reduce((maior, item) => (item.valor > maior.valor ? item : maior))
  const soma = valores.reduce((a, b) => a + b, 0)
  const resumo = `${titulo}: ${numero(soma)} ${unidade}; o maior número foi ${pico.rotulo}, com ${numero(pico.valor)}.`

  return (
    <figure className={gx('figura')}>
      <div className={gx('grafico grafico--baixo')} role="img" aria-label={resumo}>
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
          </svg>
          <div className={gx('colunas')} style={{ gridTemplateColumns: `repeat(${String(total)}, minmax(0, 1fr))` }}>
            {itens.map((item) => (
              <span
                key={item.chave}
                className={gx('coluna')}
                title={`${item.rotulo}: ${numero(item.valor)} ${unidade}`}
                style={{
                  height: `${String(posicao(item.valor, maximo))}%`,
                  minHeight: item.valor > 0 ? 2 : 0,
                  background: COR.azul,
                }}
              />
            ))}
          </div>
        </div>
        <div className={gx('eixo-x')}>
          {(rotulosX ?? indicesDosRotulos(total)).map((i) => (
            <span key={i} style={{ left: `${String(((i + 0.5) / total) * 100)}%`, transform: 'translateX(-50%)' }}>
              {itens[i]?.rotulo}
            </span>
          ))}
        </div>
      </div>
      <TabelaOculta
        legenda={titulo}
        colunas={[nomeDoItem, unidade]}
        linhas={itens.map((item) => [item.rotulo, numero(item.valor)])}
      />
    </figure>
  )
}
