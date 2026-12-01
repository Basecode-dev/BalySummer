import type { CSSProperties, ReactNode } from 'react'
import type { EstoquePorItem as Dados, Farol, ItemDoEstoque } from '@baly/core/resgate/estoquePorItem'
import { LIMITES_DO_FAROL, ROTULO_DO_FAROL, textoDasFaixas, textoDoDura } from '@baly/core/resgate/estoquePorItem'
import { px } from '@/components/painel/colega'
import { dataHora, numero } from '@/lib/equipe/datas'
import { textoPorcento } from '@/lib/equipe/graficos'
import { Legenda } from './Apoio.tsx'
import { BotaoImprimir } from './BotaoImprimir.tsx'
import { COR, gx } from './classes.ts'

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const ID_DA_SECAO = 'estoque-por-item'

/** O selo de cada cor: os do colega (verde "ok", amarelo "em análise", vermelho "erro"). */
const SELO: Readonly<Record<Farol, string>> = {
  verde: 'status--ok',
  amarelo: 'status--analise',
  vermelho: 'status--erro',
}
const CORES: readonly Farol[] = ['vermelho', 'amarelo', 'verde']

/** As partes da barra. A falta é listrada (não depende só da cor); o livre, um verde mais claro que o entregue. */
const PARTES = {
  entregue: { titulo: 'Entregue', legenda: 'Entregue', cor: COR.verde },
  aEntregar: { titulo: 'Prometido, a entregar', legenda: 'Prometido, a entregar', cor: COR.azul },
  falta: {
    titulo: 'Falta',
    legenda: 'Falta (prometido sem estoque)',
    cor: 'repeating-linear-gradient(45deg, var(--erro) 0 6px, color-mix(in srgb, var(--erro) 45%, #fff) 6px 12px)',
  },
  livre: {
    titulo: 'Livre',
    legenda: 'Livre para os próximos brindes',
    cor: 'color-mix(in srgb, var(--verde-claro) 50%, #fff)',
  },
} as const
type Parte = keyof typeof PARTES
const LEGENDA = Object.values(PARTES).map((p) => ({ nome: p.legenda, cor: p.cor }))

/** "A", "A e B", "A, B e C". */
function emLista(nomes: readonly string[]): string {
  const ultimo = nomes.at(-1) ?? ''
  return nomes.length <= 1 ? ultimo : `${nomes.slice(0, -1).join(', ')} e ${ultimo}`
}

function livreEmTexto(i: ItemDoEstoque): string {
  if (i.livre < 0) return `faltam ${numero(-i.livre)}`
  return `${numero(i.livre)} livres`
}

/** O detalhe do quadro com um item só: quanto falta, ou quanto sobra e por quanto tempo. */
function detalhe(i: ItemDoEstoque): string {
  if (i.livre < 0) return `faltam ${numero(-i.livre)} para os brindes já concedidos`
  if (i.livre === 0) return 'sem estoque livre'
  const dura = i.dura.tipo === 'sem_ritmo' ? '' : ` · ${textoDoDura(i.dura)}`
  return `${livreEmTexto(i)}${i.pct_livre === null ? '' : ` (${textoPorcento(i.pct_livre)})`}${dura}`
}

function Selo({ farol }: { readonly farol: Farol }) {
  return (
    <span className={px('status', SELO[farol])} data-farol={farol}>
      {ROTULO_DO_FAROL[farol]}
    </span>
  )
}

function Barra({ item }: { readonly item: ItemDoEstoque }) {
  const falta = Math.max(0, -item.livre)
  const entregue = Math.max(0, Math.min(item.entregue, item.prometido))
  const valores: Readonly<Record<Parte, number>> = {
    entregue,
    aEntregar: Math.max(0, item.prometido - entregue - falta),
    falta,
    livre: Math.max(0, item.livre),
  }
  const descricao =
    `${item.nome}: ${numero(item.comprado)} comprados, ${numero(item.prometido)} prometidos, ` +
    `${numero(item.entregue)} entregues, ${livreEmTexto(item)}.`
  return (
    <div className={gx('barra-do-item')} role="img" aria-label={descricao}>
      {(Object.keys(PARTES) as Parte[]).map((parte) =>
        valores[parte] <= 0 ? null : (
          <span
            key={parte}
            title={`${PARTES[parte].titulo}: ${numero(valores[parte])}`}
            style={{ flex: `${String(valores[parte])} 0 0`, background: PARTES[parte].cor }}
          />
        ),
      )}
    </div>
  )
}

function NomeDoItem({ item, children }: { readonly item: ItemDoEstoque; readonly children?: ReactNode }) {
  return (
    <div>
      <b>{item.nome}</b>
      {item.inativa ? <small>faixa inativa</small> : null}
      {children}
    </div>
  )
}

/**
 * S-28 (P-371): a seção "Estoque por item", embaixo de tudo na tela do Estoque, para a Baly apresentar quando pede mais
 * compras: cada item físico uma vez (o fardo, as faixas com estoque próprio e o ioiô), com os quadros do farol, uma
 * barra por item e a tabela. Só lê: repor e ajustar continuam na tabela da logística. Os números vêm prontos do núcleo
 * (`estoquePorItem`); `atualizadoEm` é a hora em que a página foi montada.
 */
export function EstoquePorItem({ dados, atualizadoEm }: { readonly dados: Dados; readonly atualizadoEm: string }) {
  const porChave = new Map(dados.itens.map((i) => [i.chave, i] as const))
  const cabecaDoDura = dados.ritmo === null ? 'Dura' : `Dura (ritmo dos últimos ${String(dados.ritmo.dias)} dias)`

  return (
    <section id={ID_DA_SECAO} className={px('cartao pilha')} style={g('18px')} aria-labelledby="por-item-titulo">
      <div className={gx('topo-do-estoque')}>
        <div>
          <span className={px('rotulo')}>Para apresentar</span>
          <h2 id="por-item-titulo">Estoque por item</h2>
          <p className={px('peq suave')}>
            Cada item aparece uma vez, somando todas as faixas que o levam. <b>Prometido</b> = brindes já concedidos
            (entregues ou não). <b>Livre</b> = comprado − prometido. Atualizado em {dataHora(atualizadoEm)}.
          </p>
        </div>
        <BotaoImprimir alvo={ID_DA_SECAO} />
      </div>

      <div className={gx('quadros')}>
        {CORES.map((cor) => {
          const doQuadro = dados.quadros[cor].flatMap((chave) => porChave.get(chave) ?? [])
          const [unico] = doQuadro.length === 1 ? doQuadro : []
          return (
            <div key={cor} className={gx('quadro', `quadro--${cor}`)}>
              <span>{ROTULO_DO_FAROL[cor]}</span>
              <b>{doQuadro.length === 0 ? 'Nenhum item' : emLista(doQuadro.map((i) => i.nome))}</b>
              {unico === undefined ? null : <small>{detalhe(unico)}</small>}
            </div>
          )
        })}
      </div>

      <ul className={gx('itens-do-estoque')}>
        {dados.itens.map((i) => (
          <li key={i.chave} className={gx('item-do-estoque')}>
            <NomeDoItem item={i}>
              <small>{textoDasFaixas(i.faixas)}</small>
            </NomeDoItem>
            <div>
              <Barra item={i} />
              <span className={px('peq')}>
                {numero(i.comprado)} comprados · {numero(i.prometido)} prometidos ·{' '}
                {i.livre < 0 || i.pct_livre === null ? (
                  <b>{livreEmTexto(i)}</b>
                ) : (
                  <>
                    <b>{livreEmTexto(i)}</b> ({textoPorcento(i.pct_livre)})
                  </>
                )}
              </span>
            </div>
            <Selo farol={i.farol} />
          </li>
        ))}
      </ul>
      <Legenda itens={LEGENDA} forma="bloco" />

      <div className={px('rolagem')}>
        <table className={px('tabela')}>
          <caption className={px('sr')}>
            Estoque por item: comprado, prometido, entregue, livre, farol e duração
          </caption>
          <thead>
            <tr>
              <th>Item</th>
              <th className={px('dir')}>Comprado</th>
              <th className={px('dir')}>Prometido</th>
              <th className={px('dir')}>Entregue</th>
              <th className={px('dir')}>Livre</th>
              <th>Farol</th>
              <th>{cabecaDoDura}</th>
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((i) => (
              <tr key={i.chave}>
                <td>
                  <b>{i.nome}</b>
                  {i.inativa ? <span className={px('mini suave')}> · faixa inativa</span> : null}
                </td>
                <td className={px('dir')}>{numero(i.comprado)}</td>
                <td className={px('dir')}>{numero(i.prometido)}</td>
                <td className={px('dir')}>{numero(i.entregue)}</td>
                <td className={px('dir')}>
                  <b>{i.livre < 0 ? `−${numero(-i.livre)}` : numero(i.livre)}</b>
                </td>
                <td>
                  <Selo farol={i.farol} />
                </td>
                <td className={px('suave')}>{textoDoDura(i.dura)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dados.ritmo === null ? (
        <p className={px('mini suave')}>O &quot;Dura&quot; aparece depois da atualização do banco.</p>
      ) : null}
      <p className={px('mini suave')}>
        Farol: verde com {LIMITES_DO_FAROL.verde}% ou mais livre; amarelo de {LIMITES_DO_FAROL.amarelo}% a menos de{' '}
        {LIMITES_DO_FAROL.verde}%; vermelho abaixo de {LIMITES_DO_FAROL.amarelo}%, zerado ou em falta.
        {dados.ritmo === null
          ? null
          : ` Dura: por quanto tempo o livre dá, se os brindes seguirem no ritmo dos últimos ${String(dados.ritmo.dias)} dias (o ritmo inclui os brindes concedidos de uma vez quando uma faixa é ativada).`}
      </p>
    </section>
  )
}
