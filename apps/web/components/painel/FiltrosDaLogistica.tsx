'use client'

import { useRef } from 'react'
import { STATUS_DA_LOGISTICA } from '@baly/core/resgate/esquemas'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { px } from './colega.ts'
import { SELO_DO_RESGATE } from './statusDoResgate.ts'

/**
 * As ferramentas da lista de entregas do colega (busca + situação), num formulário `GET`: o filtro vale no servidor
 * (`logistica listar`), só por protocolo e situação (a busca por nome não existe, por segurança). Trocar a situação
 * já busca; a busca vai no Enter. Nada de dado pessoal na URL. Só as situações da logística (`STATUS_DA_LOGISTICA` do
 * núcleo, com o "Não entregue" da S-12): o brinde `disponivel` (aguardando o endereço e o celular no perfil) e o legado
 * `aguardando_endereco` não chegam a ela.
 */
export function FiltrosDaLogistica({
  status,
  protocolo,
}: {
  readonly status: StatusDoResgate | undefined
  readonly protocolo: string | undefined
}) {
  const form = useRef<HTMLFormElement>(null)
  return (
    <form ref={form} className={px('ferramentas')} method="get" action="/admin/resgates">
      <input
        className={px('entrada')}
        type="search"
        name="protocolo"
        placeholder="Buscar por protocolo"
        aria-label="Buscar"
        autoComplete="off"
        defaultValue={protocolo ?? ''}
      />
      <select
        className={px('entrada')}
        name="status"
        aria-label="Situação"
        style={{ maxWidth: '240px' }}
        defaultValue={status ?? 'todos'}
        onChange={() => {
          form.current?.requestSubmit()
        }}
      >
        <option value="todos">Todas as situações</option>
        {STATUS_DA_LOGISTICA.map((s) => (
          <option key={s} value={s}>
            {SELO_DO_RESGATE[s].rotulo}
          </option>
        ))}
      </select>
    </form>
  )
}
