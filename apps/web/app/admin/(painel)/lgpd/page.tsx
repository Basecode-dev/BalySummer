import type { Metadata } from 'next'
import Link from 'next/link'
import { diaMesAno } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerPedidosLgpd } from '@/lib/dados/equipe'

export const metadata: Metadata = { title: 'Pedidos LGPD' }

const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

/**
 * W1, portada 1:1 do `admin-lgpd.html` do colega (só gestão): os pedidos dos participantes, sem dado pessoal (nem
 * nome, CPF, e-mail ou `user_id`), por cursor. O atendimento (exportar ou anonimizar) fica fora do painel.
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
                    lista.dados.itens.map((p) => (
                      <tr key={p.protocolo}>
                        <td className={px('mono')}>{p.protocolo}</td>
                        <td>{p.tipo === 'acesso' ? 'Acesso' : 'Exclusão'}</td>
                        <td>
                          {p.status === 'pendente' ? (
                            <span className={px('status status--analise')}>Pendente</span>
                          ) : (
                            <span className={px('status status--ok')}>Atendido</span>
                          )}
                        </td>
                        <td>{diaMesAno(p.em)}</td>
                        <td>{diaMesAno(p.prazo_ate)}</td>
                      </tr>
                    ))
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
      <p className={px('mini suave')}>
        A lista não mostra dados pessoais. O atendimento (exportar ou anonimizar) é feito pela administração técnica,
        fora do painel.
      </p>
    </>
  )
}
