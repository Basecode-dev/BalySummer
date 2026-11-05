import type { ReactNode } from 'react'
import { Icone } from '@/components/app/Icone'
import { px } from './colega.ts'

/**
 * O aviso do colega (`.aviso`, `.aviso--erro`, `.aviso--alerta`, `.aviso--ok`), com o ícone de cada um como no HTML
 * dele: triângulo no erro e no alerta, "✓" no ok e "i" no informativo.
 */
export function Aviso({
  tipo = 'info',
  children,
  id,
}: {
  readonly tipo?: 'info' | 'erro' | 'alerta' | 'ok'
  readonly children: ReactNode
  readonly id?: string
}) {
  return (
    <div className={px('aviso', tipo === 'info' ? '' : `aviso--${tipo}`)} role="status" id={id}>
      <Icone nome={tipo === 'ok' ? 'check' : tipo === 'info' ? 'info' : 'alerta'} />
      <div>{children}</div>
    </div>
  )
}
