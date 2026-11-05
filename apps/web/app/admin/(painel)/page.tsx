import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { hora } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerEu, lerFila, lerPainel } from '@/lib/dados/equipe'
import { haQuanto, numero } from '@/lib/equipe/datas'
import { primeiraRota } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Dashboard' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** "4.2%": uma casa, como no mockup. */
function porcento(pct: number): string {
  return `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`
}

function Barra({
  rotulo,
  valor,
  largura,
  alerta = false,
}: {
  readonly rotulo: string
  readonly valor: string
  readonly largura: number
  readonly alerta?: boolean
}) {
  const pct = Math.max(0, Math.min(100, Math.round(largura)))
  return (
    <div className={px('barra-h', alerta && 'barra-h--alerta')}>
      <span>{rotulo}</span>
      <div className={px('barra')} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${String(pct)}%` }} />
      </div>
      <b>{valor}</b>
    </div>
  )
}

/**
 * `/admin`, portada 1:1 do `admin.html` do colega: o dashboard da gestão e da leitura (D1, só agregados do instantâneo
 * de 60 s: participantes, fila, decisões de hoje, pontos, recompensas por situação, estoque baixo e alertas). Quem
 * não tem o dashboard em `eu.telas` vai para a primeira tela dele (auditor: moderação; logística: entregas). As
 * recompensas "aguardando endereço" não vêm do painel do banco: a barra fica de fora.
 */
export default async function Dashboard() {
  const eu = await lerEu()
  if (!eu.ok) return null
  if (!eu.dados.telas.includes('dashboard')) {
    const rota = primeiraRota(eu.dados.telas)
    if (rota !== null && rota !== '/admin') redirect(rota)
    return <Aviso>{rotulosDoPainel.sem_telas}</Aviso>
  }
  const [painel, fila] = await Promise.all([
    lerPainel(),
    eu.dados.telas.includes('moderacao') ? lerFila() : Promise.resolve(null),
  ])
  if (!painel.ok) return <Aviso tipo="erro">{painel.mensagem}</Aviso>
  const p = painel.dados
  const situacoes = [
    { rotulo: 'Endereço confirmado', valor: p.resgates.solicitado + p.resgates.aprovado },
    { rotulo: 'Separada', valor: p.resgates.separado },
    { rotulo: 'Enviada', valor: p.resgates.enviado },
    { rotulo: 'Entregue', valor: p.resgates.entregue },
    { rotulo: 'Cancelada', valor: p.resgates.cancelado },
  ]
  const totalResgates = situacoes.reduce((soma, s) => soma + s.valor, 0)
  const maisAntigo = fila?.ok === true ? fila.dados.mais_antigo_em : null
  const atualizado = Date.parse(p.atualizado_em)

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Visão geral</span>
          <h1>Dashboard</h1>
        </div>
        <div className={px('linha')}>
          <span className={px('ao-vivo')}>Ao vivo · atualizado às {hora(p.atualizado_em)}</span>
        </div>
      </div>
      <div className={px('kpis')}>
        <div className={px('cartao kpi')}>
          <span>Participantes</span>
          <b>{numero(p.participantes.total)}</b>
          <span>+{numero(p.participantes.hoje)} hoje</span>
        </div>
        <Link className={px('cartao kpi')} href="/admin/moderacao">
          <span>Cupons na fila</span>
          <b>{numero(p.cupons.na_fila)}</b>
          <span>{maisAntigo === null ? 'na fila' : `mais antigo ${haQuanto(maisAntigo, atualizado)}`}</span>
        </Link>
        <div className={px('cartao kpi')}>
          <span>Validados hoje</span>
          <b>{numero(p.cupons.aprovados_hoje)}</b>
          <span>cupons</span>
        </div>
        <div className={px('cartao kpi')}>
          <span>Recusados hoje</span>
          <b>{numero(p.cupons.reprovados_hoje)}</b>
          <span>cupons</span>
        </div>
        <div className={px('cartao kpi')}>
          <span>Pontos emitidos</span>
          <b>{numero(p.pontos.emitidos)}</b>
          <span>desde o início</span>
        </div>
        <Link className={px('cartao kpi', p.alertas_nao_vistos > 0 && 'kpi--alerta')} href="/admin/auditoria#alertas">
          <span>Alertas não vistos</span>
          <b>{numero(p.alertas_nao_vistos)}</b>
          <span>abrir alertas →</span>
        </Link>
      </div>
      <div className={px('colunas colunas--meio')}>
        <section className={px('cartao pilha')} style={g('14px')}>
          <div className={px('linha entre')}>
            <h2>Recompensas por situação</h2>
            <Link className={px('peq')} href="/admin/resgates">
              Ver entregas
            </Link>
          </div>
          <div className={px('barras')}>
            {situacoes.map((s) => (
              <Barra
                key={s.rotulo}
                rotulo={s.rotulo}
                valor={numero(s.valor)}
                largura={totalResgates === 0 ? 0 : (s.valor / totalResgates) * 100}
              />
            ))}
          </div>
        </section>
        <section className={px('cartao pilha')} style={g('14px')}>
          <div className={px('linha entre')}>
            <h2>Estoque baixo</h2>
            <Link className={px('peq')} href="/admin/estoque">
              Ver estoque
            </Link>
          </div>
          <div className={px('barras')}>
            {p.estoque_baixo.length === 0 ? (
              <p className={px('peq suave')}>Nenhum item com estoque baixo.</p>
            ) : (
              p.estoque_baixo.map((e) => (
                <Barra
                  key={e.premio_id}
                  rotulo={e.modelo}
                  valor={porcento(e.pct_restante)}
                  largura={e.pct_restante}
                  alerta
                />
              ))
            )}
          </div>
          <p className={px('mini suave')}>Percentual do estoque total ainda disponível.</p>
        </section>
      </div>
      <p className={px('mini suave')}>Números de um retrato recalculado a cada 60 segundos.</p>
    </>
  )
}
