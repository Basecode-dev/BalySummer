import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { diaMesAno } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerPedidosLgpd } from '@/lib/dados/equipe'
import { prazoNaGestao, situacaoNaGestao, totaisDaLista } from '@/lib/lgpd/gestao'
import { rotulosDaLgpd } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Pedidos LGPD' }

const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * W1, portada 1:1 do `admin-lgpd.html` do colega (só gestão): os pedidos dos participantes, sem dado pessoal (nem
 * nome, CPF, e-mail ou `user_id`), por cursor. S-10 (12/11): no topo, os totais de todos os pendentes (vencendo em até
 * 3 dias em alerta, vencidos em vermelho) e, acima de zero, as exclusões com o acesso a encerrar (em alerta, como a
 * situação delas na tabela); o prazo em destaque nos pendentes; o protocolo leva ao pedido, onde a gestão atende (o
 * link não faz prefetch: cada abertura do pedido fica registrada).
 */
export default async function PedidosLgpd({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const lista = await lerPedidosLgpd(cursor)
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Sistema</span>
          <h1>Pedidos LGPD</h1>
        </div>
        <div className={px('linha')} />
      </div>
      {!lista.ok ? (
        <Aviso tipo="erro">{lista.mensagem}</Aviso>
      ) : (
        <>
          <div className={px('linha')} style={g('8px')} role="group" aria-label={rotulosDaLgpd.totais}>
            {totaisDaLista(lista.dados).map((t) => (
              <span key={t.rotulo} className={px('status', t.classe)}>
                {t.rotulo}
              </span>
            ))}
          </div>
          <div className={px('cartao tabela-cartao')}>
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <thead>
                  <tr>
                    <th>Protocolo</th>
                    <th>Tipo</th>
                    <th>Situação</th>
                    <th>Aberto em</th>
                    <th>Prazo</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={px('suave')}>
                        Nenhum pedido.
                      </td>
                    </tr>
                  ) : (
                    lista.dados.itens.map((p) => {
                      const situacao = situacaoNaGestao(p)
                      const prazo = prazoNaGestao(p)
                      return (
                        <tr key={p.protocolo}>
                          <td className={px('mono')}>
                            <Link href={`/admin/lgpd/${p.protocolo}`} prefetch={false}>
                              {p.protocolo}
                            </Link>
                          </td>
                          <td>{p.tipo === 'acesso' ? rotulosDaLgpd.tipo_acesso : rotulosDaLgpd.tipo_exclusao}</td>
                          <td>
                            <span className={px('status', situacao.classe)}>{situacao.rotulo}</span>
                          </td>
                          <td>{diaMesAno(p.em)}</td>
                          <td>
                            {prazo.classe === null ? (
                              prazo.texto
                            ) : (
                              <span className={px('status', prazo.classe)}>{prazo.texto}</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {lista.dados.proximo_cursor === null ? null : (
            <Link
              className={px('botao botao--contorno')}
              href={`/admin/lgpd?cursor=${encodeURIComponent(lista.dados.proximo_cursor)}`}
              style={{ justifySelf: 'center' }}
            >
              Carregar mais
            </Link>
          )}
        </>
      )}
      <p className={px('mini suave')}>{rotulosDaLgpd.rodape_da_lista}</p>
    </>
  )
}
