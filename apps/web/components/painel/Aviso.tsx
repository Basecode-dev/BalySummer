import type { ReactNode } from 'react'
import { Icone } from '@/components/app/Icone'
import { px } from './colega.ts'

/**
 * O aviso do colega (`.aviso`, `.aviso--erro`, `.aviso--alerta`, `.aviso--ok`), com o ícone de cada um como no HTML
 * dele: triângulo no erro e no alerta, "✓" no ok e "i" no informativo. `role="status"` por padrão; `alert` para a
 * recusa que aparece dentro de uma janela de confirmação (lida na hora pelo leitor de tela).
 */
export function Aviso({
  tipo = 'info',
  children,
  id,
  role = 'status',
}: {
  readonly tipo?: 'info' | 'erro' | 'alerta' | 'ok'
  readonly children: ReactNode
  readonly id?: string
  readonly role?: 'status' | 'alert'
}) {
  return (
    <div className={px('aviso', tipo === 'info' ? '' : `aviso--${tipo}`)} role={role} id={id}>
      <Icone nome={tipo === 'ok' ? 'check' : tipo === 'info' ? 'info' : 'alerta'} />
      <div>{children}</div>
    </div>
  )
}
