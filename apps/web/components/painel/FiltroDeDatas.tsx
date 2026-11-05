'use client'

import { useRef } from 'react'
import type { CSSProperties } from 'react'
import { px } from './colega.ts'

/**
 * O período da auditoria do colega ("De" e "Até", `.ferramentas`), num formulário `GET`: o filtro vale no servidor
 * (`auditoria listar`, por dia). Trocar uma data já busca. Nada além das datas vai na URL.
 */
export function FiltroDeDatas({ de, ate }: { readonly de: string | undefined; readonly ate: string | undefined }) {
  const form = useRef<HTMLFormElement>(null)
  const enviar = () => {
    form.current?.requestSubmit()
  }
  return (
    <form ref={form} className={px('ferramentas')} method="get" action="/admin/auditoria">
      <label className={px('peq linha')} style={{ '--g': '8px' } as CSSProperties}>
        De{' '}
        <input
          className={px('entrada')}
          type="date"
          name="de"
          defaultValue={de ?? ''}
          style={{ width: 'auto', minWidth: 0 }}
          onChange={enviar}
        />
      </label>
      <label className={px('peq linha')} style={{ '--g': '8px' } as CSSProperties}>
        Até{' '}
        <input
          className={px('entrada')}
          type="date"
          name="ate"
          defaultValue={ate ?? ''}
          style={{ width: 'auto', minWidth: 0 }}
          onChange={enviar}
        />
      </label>
    </form>
  )
}
