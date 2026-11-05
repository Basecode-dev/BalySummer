import type { Metadata } from 'next'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { Equipe } from '@/components/painel/Equipe'
import { lerUsuarios } from '@/lib/dados/equipe'

export const metadata: Metadata = { title: 'Equipe' }

const CURSOR = /^[A-Za-z0-9_-]{1,200}$/

/**
 * X1 a X3, portada 1:1 do `admin-usuarios.html` do colega (só gestão): a equipe, por cursor, com convidar e papéis.
 * Para os outros papéis, o serviço responde `sem_permissao` e a tela mostra a mensagem.
 */
export default async function PaginaDaEquipe({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const lista = await lerUsuarios(cursor)
  if (!lista.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>Sistema</span>
            <h1>Equipe</h1>
          </div>
        </div>
        <Aviso tipo="erro">{lista.mensagem}</Aviso>
      </>
    )
  }
  return (
    <Equipe
      itens={lista.dados.itens}
      proximos={
        lista.dados.proximo_cursor === null
          ? null
          : `/admin/usuarios?cursor=${encodeURIComponent(lista.dados.proximo_cursor)}`
      }
    />
  )
}
