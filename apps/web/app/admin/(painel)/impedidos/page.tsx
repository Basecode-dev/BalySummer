import type { Metadata } from 'next'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { Impedidos } from '@/components/painel/Impedidos'
import { lerImpedidos } from '@/lib/dados/equipe'
import { rotulosDosImpedidos } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'CPFs impedidos' }

const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

/**
 * CPFs impedidos (S-09): só o administrador (auditor com `admin_roles.adm`); para os outros, o serviço responde
 * `sem_permissao` e a tela mostra a mensagem (o menu só tem a tela quando `eu.telas` a traz). O mockup do colega não
 * tem esta tela: ela usa o desenho das telas de gestão dele.
 */
export default async function CpfsImpedidos({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const lista = await lerImpedidos(cursor)
  if (!lista.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>{rotulosDosImpedidos.rotulo}</span>
            <h1>{rotulosDosImpedidos.titulo}</h1>
          </div>
        </div>
        <Aviso tipo="erro">{lista.mensagem}</Aviso>
      </>
    )
  }
  return (
    <Impedidos
      itens={lista.dados.itens}
      proximos={
        lista.dados.proximo_cursor === null
          ? null
          : `/admin/impedidos?cursor=${encodeURIComponent(lista.dados.proximo_cursor)}`
      }
    />
  )
}
