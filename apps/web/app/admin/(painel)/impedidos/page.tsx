import type { Metadata } from 'next'
import { Impedidos } from '@/components/painel/Impedidos'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import { lerImpedidos } from '@/lib/dados/equipe'
import { rotulosDaLogistica, rotulosDosImpedidos } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'CPFs impedidos' }

const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

/**
 * CPFs impedidos (S-09): só o administrador (auditor com `admin_roles.adm`); para os outros, o serviço responde
 * `sem_permissao` e a tela mostra a mensagem (o menu só tem a tela quando `eu.telas` a traz).
 */
export default async function CpfsImpedidos({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const lista = await lerImpedidos(cursor)
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDosImpedidos.rotulo}</span>
          <h1>{rotulosDosImpedidos.titulo}</h1>
        </div>
      </div>
      <p className={estilos.suave}>{rotulosDosImpedidos.explicacao}</p>
      {lista.ok ? (
        <>
          <Impedidos itens={lista.dados.itens} />
          {lista.dados.proximo_cursor === null ? null : (
            <div>
              <LinkBotao
                href={`/admin/impedidos?cursor=${encodeURIComponent(lista.dados.proximo_cursor)}`}
                variante="contorno"
                pequeno
              >
                {rotulosDaLogistica.proximos}
              </LinkBotao>
            </div>
          )}
        </>
      ) : (
        <Alerta tipo="erro">{lista.mensagem}</Alerta>
      )}
    </>
  )
}
