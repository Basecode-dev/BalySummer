import type { CSSProperties } from 'react'
import type { SaidaResumo } from '@baly/core/painel/esquemas'
import { px } from '@/components/painel/colega'
import { numero } from '@/lib/equipe/datas'
import { barraDoBrinde, ESTADOS_DO_BRINDE, nivelDoDiaDePrazo, rotuloDoDiaDePrazo } from '@/lib/equipe/graficos'
import type { EstadoDoBrinde, NivelDoDiaDePrazo } from '@/lib/equipe/graficos'
import { BarrasHorizontais } from './BarrasHorizontais.tsx'
import { Legenda, SemDados } from './Apoio.tsx'
import { COR, gx } from './classes.ts'

type Brinde = SaidaResumo['brindes_por_faixa'][number]
type Prazos = SaidaResumo['prazos']
type PrazosPorDia = SaidaResumo['prazos_por_dia']

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** Os estados do brinde concedido, na ordem do caminho (do participante até a entrega). Cores validadas lado a lado. */
interface Estado {
  readonly nome: string
  /** Depois do número, no singular e no plural ("1 enviado", "4 enviados"). */
  readonly um: string
  readonly varios: string
  readonly cor: string
}

const ESTADOS: Readonly<Record<EstadoDoBrinde, Estado>> = {
  disponivel: {
    nome: 'Aguardando o participante',
    um: 'aguardando o participante',
    varios: 'aguardando o participante',
    cor: COR.ceu,
  },
  em_conferencia: { nome: 'Em conferência', um: 'em conferência', varios: 'em conferência', cor: COR.laranja },
  com_logistica: { nome: 'Com a logística', um: 'com a logística', varios: 'com a logística', cor: COR.azul },
  enviados: { nome: 'Enviados', um: 'enviado', varios: 'enviados', cor: COR.verdeClaro },
  entregues: { nome: 'Entregues', um: 'entregue', varios: 'entregues', cor: COR.verde },
}

/** "1 enviado", "4 enviados". */
const contagem = (valor: number, um: string, varios: string) => `${numero(valor)} ${valor === 1 ? um : varios}`

const LEGENDA = [
  ...ESTADOS_DO_BRINDE.map((estado) => ({ nome: ESTADOS[estado].nome, cor: ESTADOS[estado].cor })),
  { nome: 'Estoque livre', cor: COR.trilho },
]

function seloDoEstoque(restante: number, total: number): { readonly classe: string; readonly texto: string } {
  if (restante < 0) {
    const verbo = restante === -1 ? 'Falta' : 'Faltam'
    return { classe: 'status--erro', texto: `${verbo} ${numero(-restante)} (estoque ${numero(total)})` }
  }
  if (restante === 0) return { classe: 'status--alerta', texto: `Sem estoque livre (de ${numero(total)})` }
  return {
    classe: 'status--ok',
    texto: `${restante === 1 ? 'Resta' : 'Restam'} ${numero(restante)} de ${numero(total)}`,
  }
}

/**
 * Brindes por faixa (S-09): de cada prêmio, os concedidos empilhados por estado sobre o estoque total; o trilho que
 * sobra é o estoque livre. Concedido acima do estoque (`estoque_restante` negativo): o selo fica vermelho com quantos
 * faltam, e um traço marca onde o estoque acabou. Cancelados não ocupam estoque: só o número.
 */
export function BrindesPorFaixa({ brindes }: { readonly brindes: readonly Brinde[] }) {
  if (brindes.length === 0) return <SemDados texto="Nenhuma faixa de brinde cadastrada." />

  return (
    <div className={px('pilha')} style={g('14px')}>
      <Legenda itens={LEGENDA} forma="bloco" />
      <ul className={gx('brindes')}>
        {brindes.map((b) => {
          const barra = barraDoBrinde(b)
          const selo = seloDoEstoque(b.estoque_restante, b.estoque_total)
          const contagens = ESTADOS_DO_BRINDE.filter((estado) => b[estado] > 0).map((estado) =>
            contagem(b[estado], ESTADOS[estado].um, ESTADOS[estado].varios),
          )
          const cancelados = b.cancelados > 0 ? [contagem(b.cancelados, 'cancelado', 'cancelados')] : []
          const resumo = [...contagens, ...cancelados].join(' · ')
          return (
            <li key={b.premio_id} className={gx('brinde')}>
              <div className={px('linha entre')} style={g('8px')}>
                <span>
                  <b>{b.modelo}</b>{' '}
                  <span className={px('mini suave')}>
                    {numero(b.faixa_pontos)} pontos{b.ativo ? '' : ' · faixa inativa'}
                  </span>
                </span>
                <span className={px('status', selo.classe)}>{selo.texto}</span>
              </div>
              <div
                className={gx('empilhada')}
                role="img"
                aria-label={`${b.modelo}: ${resumo === '' ? 'nenhum concedido' : resumo}. ${selo.texto}.`}
              >
                <div className={gx('trilho')}>
                  {ESTADOS_DO_BRINDE.map((estado) => {
                    const fatia = barra.fatias[estado]
                    return fatia.largura <= 0 ? null : (
                      <span
                        key={estado}
                        title={`${ESTADOS[estado].nome}: ${numero(b[estado])}`}
                        style={{
                          left: `${String(fatia.inicio)}%`,
                          width: `${String(fatia.largura)}%`,
                          background: ESTADOS[estado].cor,
                        }}
                      />
                    )
                  })}
                </div>
                {barra.limite === null ? null : (
                  <span
                    className={gx('limite')}
                    title={`Fim do estoque (${numero(b.estoque_total)})`}
                    style={{ left: `${String(barra.limite)}%` }}
                  />
                )}
              </div>
              <p className={px('mini suave')}>{resumo === '' ? 'Nenhum concedido ainda.' : resumo}</p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const COR_DO_PRAZO: Readonly<Record<NivelDoDiaDePrazo, string>> = {
  atrasado: COR.erro,
  critico: COR.erro,
  alerta: COR.amarelo,
  ok: COR.verde,
}

/**
 * O prazo de postagem (30 dias da confirmação, regulamento 9.2) dos pedidos que ainda dependem da equipe: atrasados e
 * até 3 dias em vermelho, até 7 em amarelo, em dia em verde (as mesmas cores da barra da tela de Entregas). S-18
 * (26/11): um dia por barra, em dias corridos, do mais atrasado ao mais longe; sem os dias (o banco antes do
 * `aplicar`), as faixas de antes.
 */
export function PrazosDePostagem({
  prazos,
  porDia = null,
}: {
  readonly prazos: Prazos
  readonly porDia?: PrazosPorDia
}) {
  const total = prazos.atrasados + prazos.ate_3_dias + prazos.ate_7_dias + prazos.em_dia
  if (porDia !== null) {
    return (
      <>
        <BarrasHorizontais
          titulo="Prazos de postagem, um dia por barra"
          base={total}
          vazio="Nenhum pedido esperando postagem."
          itens={porDia.map((d) => ({
            chave: String(d.dias),
            rotulo: rotuloDoDiaDePrazo(d.dias),
            valor: d.total,
            cor: COR_DO_PRAZO[nivelDoDiaDePrazo(d.dias)],
          }))}
        />
        {total === 0 ? null : <p className={px('mini suave')}>Dias corridos, como os 30 dias da postagem.</p>}
      </>
    )
  }
  return (
    <BarrasHorizontais
      titulo="Prazos de postagem"
      base={total}
      vazio="Nenhum pedido esperando postagem."
      itens={[
        {
          chave: 'atrasados',
          rotulo: 'Atrasados',
          detalhe: 'passaram dos 30 dias',
          valor: prazos.atrasados,
          cor: COR.erro,
        },
        { chave: 'ate_3_dias', rotulo: 'Vencem em até 3 dias', valor: prazos.ate_3_dias, cor: COR.erro },
        { chave: 'ate_7_dias', rotulo: 'Vencem em até 7 dias', valor: prazos.ate_7_dias, cor: COR.amarelo },
        { chave: 'em_dia', rotulo: 'Em dia', valor: prazos.em_dia, cor: COR.verde },
      ]}
    />
  )
}
