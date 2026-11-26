import type { Metadata } from 'next'
import Link from 'next/link'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { PrazoDaPostagem } from '@/components/painel/PrazoDaPostagem'
import { diaMesHora } from '@/components/app/datas'
import { lerConferencia } from '@/lib/dados/equipe'

export const metadata: Metadata = { title: 'Auditar resgates' }

const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

/**
 * A conferência dos pedidos de resgate (auditoria_resgates, 10/11; S-20: também a logística): a fila dos brindes
 * liberados para a entrega (S-12, regulamento vs3: sem confirmação do participante; o brinde é liberado sozinho quando
 * o perfil tem endereço e celular), do mais antigo (o prazo de 30 dias corre desde a liberação, `confirmado_em`), com o
 * nome abreviado, os brindes e a barra do prazo. S-21 (P-346): **uma linha por pessoa**, com os brindes dela em
 * conferência, a liberação mais antiga e o prazo que vence primeiro. **Sem endereço nem celular** (só no pedido,
 * leitura auditada). Quem confere abre a pessoa (`prefetch={false}`) para confirmar, devolver ou cancelar.
 */
export default async function Conferencia({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const lista = await lerConferencia(cursor)

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Auditoria</span>
          <h1>Auditar resgates</h1>
        </div>
      </div>
      <p className={px('peq suave')}>
        Brindes liberados para a entrega (faixa atingida, com endereço e celular no perfil), uma linha por pessoa.
        Confira antes de irem para a logística: confirme, devolva para correção ou cancele.
      </p>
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
                    <th>Participante</th>
                    <th>Recompensa (faixa)</th>
                    <th>Liberado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={px('suave')}>
                        Nenhum pedido esperando a conferência.
                      </td>
                    </tr>
                  ) : (
                    lista.dados.itens.map((r) => (
                      <tr key={r.id}>
                        <td className={px('mono')}>
                          {r.brindes.map((b, n) => (
                            <span key={b.id}>
                              {n === 0 ? null : <br />}
                              {b.protocolo}
                            </span>
                          ))}
                        </td>
                        <td>
                          {r.participante}
                          {r.situacao === 'ativo' ? null : (
                            <>
                              {' '}
                              <span className={px('status status--erro')}>
                                {r.situacao === 'sinalizado' ? 'Sinalizada' : 'Bloqueada'}
                              </span>
                            </>
                          )}
                          {r.brindes.length > 1 ? (
                            <>
                              <br />
                              <span className={px('status status--info')}>{r.brindes.length} brindes</span>
                            </>
                          ) : null}
                        </td>
                        <td>
                          {r.brindes.map((b, n) => (
                            <span key={b.id}>
                              {n === 0 ? null : <br />}
                              {b.premio.modelo} ({b.pontos})
                            </span>
                          ))}
                        </td>
                        <td className={px('num')}>
                          {r.confirmado_em === null ? '—' : diaMesHora(r.confirmado_em)}
                          <PrazoDaPostagem
                            status="solicitado"
                            confirmadoEm={r.confirmado_em}
                            prazoAte={r.prazo_postagem_ate}
                          />
                        </td>
                        <td className={px('dir')}>
                          <Link
                            className={px('botao botao--peq')}
                            href={`/admin/conferencia/${String(r.id)}`}
                            prefetch={false}
                          >
                            Conferir
                          </Link>
                        </td>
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
              href={`/admin/conferencia?cursor=${encodeURIComponent(lista.dados.proximo_cursor)}`}
              style={{ justifySelf: 'center' }}
            >
              Carregar mais
            </Link>
          )}
        </>
      )}
      <p className={px('mini suave')}>
        O prazo de postagem (regulamento 9.2) é de 30 dias da confirmação da faixa, contados da liberação do brinde, e
        já está correndo: confira logo, para a logística ter tempo de separar e postar.
      </p>
    </>
  )
}
