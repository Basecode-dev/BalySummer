'use client'

import { diaMes } from '@/components/app/datas'
import { prazoDaPostagem, textoDoPrazo } from '@/lib/equipe/prazo'
import type { NivelDoPrazo } from '@/lib/equipe/prazo'
import { px } from './colega.ts'
import { useAgora } from './useAgora'

const COR: Readonly<Record<NivelDoPrazo, string>> = {
  ok: 'var(--verde)',
  alerta: 'var(--amarelo)',
  critico: 'var(--erro)',
  atrasado: 'var(--erro)',
}

/**
 * A barra do prazo de postagem (10/11, pedido da logística), com a `.barra` do CSS do colega: enche conforme os 30
 * dias passam, amarela com 7 dias ou menos e vermelha com 3. Usa o relógio do navegador (como a contagem da reserva):
 * até ele começar, só a data.
 */
export function PrazoDaPostagem({
  status,
  confirmadoEm,
  prazoAte,
}: {
  readonly status: string
  readonly confirmadoEm: string | null
  readonly prazoAte: string | null
}) {
  const agora = useAgora(60_000)
  if (prazoAte === null) return null
  const prazo = agora === null ? null : prazoDaPostagem(status, confirmadoEm, prazoAte, agora)
  return (
    <span style={{ display: 'grid', gap: 4, minWidth: 130 }}>
      <span className={px('mini suave')}>postar até {diaMes(prazoAte)}</span>
      {prazo === null ? null : (
        <>
          <span
            className={px('barra')}
            role="progressbar"
            aria-label="Prazo de postagem usado"
            aria-valuenow={prazo.usado}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ height: 6 }}
          >
            <span style={{ width: `${String(prazo.usado)}%`, background: COR[prazo.nivel] }} />
          </span>
          <span
            className={px('mini')}
            style={{ color: prazo.nivel === 'ok' ? undefined : prazo.nivel === 'alerta' ? '#7a5a00' : 'var(--erro)' }}
          >
            {textoDoPrazo(prazo)}
          </span>
        </>
      )}
    </span>
  )
}
