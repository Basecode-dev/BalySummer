import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { PedidoLgpd } from '@/components/painel/PedidoLgpd'
import { lerPedidoLgpd, motivosDaRespostaLgpd } from '@/lib/dados/equipe'
import { rotulosDaLgpd } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Pedido LGPD' }

/** O formato do protocolo (o mesmo do núcleo): fora dele, 404 sem ler nada. */
const PROTOCOLO = /^LGPD-\d{6,12}$/

/**
 * O pedido LGPD para a gestão atender (S-10, 12/11): `admin lgpd ver` (sem dado pessoal; cada abertura registra o
 * acesso). O que a tela oferece vem do `acoes` do núcleo; o que trava a exclusão, dos protocolos que ele manda.
 */
export default async function PaginaDoPedidoLgpd({ params }: { readonly params: Promise<{ protocolo: string }> }) {
  const { protocolo } = await params
  if (!PROTOCOLO.test(protocolo)) notFound()
  const r = await lerPedidoLgpd(protocolo)

  if (!r.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>
              <Link href="/admin/lgpd">{rotulosDaLgpd.voltar_a_lista}</Link>
            </span>
            <h1>{rotulosDaLgpd.pedido}</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {r.mensagem} <Link href="/admin/lgpd">Voltar à lista</Link>
        </Aviso>
      </>
    )
  }

  return <PedidoLgpd pedido={r.dados} motivos={motivosDaRespostaLgpd()} />
}
