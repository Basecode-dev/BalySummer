import { px } from '@/components/painel/colega'
import { numero } from '@/lib/equipe/datas'
import { descreverBarras, posicao, temDados } from '@/lib/equipe/graficos'
import { SemDados } from './Apoio.tsx'
import { COR, gx } from './classes.ts'

export interface ItemDaBarra {
  readonly chave: string
  readonly rotulo: string
  /** Uma linha menor sob o rótulo (ex.: a embalagem do produto). */
  readonly detalhe?: string
  readonly valor: number
  /** O texto do valor (sem isso, o número em pt-BR). */
  readonly texto?: string
  /** Sem isso, o azul (uma série só, uma cor só). */
  readonly cor?: string
}

/**
 * Barras horizontais (rótulo | barra | valor) com o trilho da `.barra` do colega. O comprimento é o valor sobre a
 * `base` (sem base, o maior valor: a maior barra enche o trilho). Os rótulos e os valores ficam escritos ao lado; para
 * o leitor de tela, o conjunto vira uma imagem com todos os valores no `aria-label`. Lista vazia ou só zeros: "Sem
 * dados ainda" (ou o texto de `vazio`).
 */
export function BarrasHorizontais({
  titulo,
  itens,
  base,
  vazio,
}: {
  readonly titulo: string
  readonly itens: readonly ItemDaBarra[]
  readonly base?: number
  readonly vazio?: string
}) {
  const valores = itens.map((item) => item.valor)
  if (!temDados(valores)) return <SemDados texto={vazio} />

  const topo = base ?? Math.max(...valores)
  const comTexto = itens.map((item) => ({ ...item, texto: item.texto ?? numero(item.valor) }))
  const descricao = descreverBarras(
    comTexto.map((item) => ({
      rotulo: item.detalhe === undefined ? item.rotulo : `${item.rotulo} (${item.detalhe})`,
      texto: item.texto,
    })),
  )

  return (
    <div className={gx('barras')} role="img" aria-label={`${titulo}. ${descricao}`}>
      {comTexto.map((item) => (
        <div key={item.chave} className={gx('linha-de-barra')} title={`${item.rotulo}: ${item.texto}`}>
          <span>
            {item.rotulo}
            {item.detalhe === undefined ? null : <small>{item.detalhe}</small>}
          </span>
          <span className={px('barra')}>
            <span style={{ width: `${String(posicao(item.valor, topo))}%`, background: item.cor ?? COR.azul }} />
          </span>
          <b>{item.texto}</b>
        </div>
      ))}
    </div>
  )
}
