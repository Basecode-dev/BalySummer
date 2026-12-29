import type { Metadata } from 'next'
import Link from 'next/link'
import { Aviso } from '@/components/painel/Aviso'
import { BaixarPlanilha } from '@/components/painel/BaixarPlanilha'
import { px } from '@/components/painel/colega'
import { FiltrosDaLogistica } from '@/components/painel/FiltrosDaLogistica'
import { PrazoDaPostagem } from '@/components/painel/PrazoDaPostagem'
import { acaoDoResgate, seloDoResgate } from '@/components/painel/statusDoResgate'
import { diaMesHora } from '@/components/app/datas'
import { lerEu, lerLogistica } from '@/lib/dados/equipe'
import { filtroDaLogistica, urlDaLogistica } from '@/lib/equipe/logistica'
import { ehLogistica } from '@/lib/equipe/papeis'

export const metadata: Metadata = { title: 'Entregas' }

/**
 * L1, portada 1:1 do `admin-resgates.html` do colega: a lista da logística (logística e gestão), por cursor, com o
 * filtro de situação e de protocolo, o prazo de postagem ("postar até") e o atraso (S-09). **Sem endereço.** A
 * logística abre o detalhe (leitura auditada, `prefetch={false}`) pelo botão do próximo passo; para a gestão a lista é
 * só leitura. Parâmetros da URL: só status, protocolo e cursor (nada de dado pessoal). 10/11 (pedido da logística):
 * o selo "N brindes" quando a mesma pessoa tem mais de um brinde aberto (para juntar num envio só) e a barra do
 * prazo de 30 dias. S-19 (26/11) e S-32 (29/12): "Baixar planilha (CSV)" da situação do filtro, só para a
 * logística. S-22 (P-346): **uma linha por envio** (os brindes da mesma pessoa, na mesma situação, para o mesmo endereço e com o mesmo rastreio),
 * com os protocolos, as recompensas e o prazo que vence primeiro; o botão abre o detalhe, com o quadro "Neste envio".
 */
export default async function Entregas({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [busca, eu] = await Promise.all([searchParams, lerEu()])
  const logistica = ehLogistica(eu.ok ? eu.dados.papeis : [])
  const filtro = filtroDaLogistica(busca, logistica)
  const lista = await lerLogistica({
    ...(filtro.status === undefined ? {} : { status: filtro.status }),
    ...(filtro.protocolo === undefined ? {} : { protocolo: filtro.protocolo }),
    ...(filtro.cursor === undefined ? {} : { cursor: filtro.cursor }),
  })

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Logística</span>
          <h1>Entregas das recompensas</h1>
        </div>
        {/* S-19 e S-32: a planilha da situação do filtro, só para a logística (o serviço confere o papel). */}
        <div className={px('linha')}>{logistica ? <BaixarPlanilha status={filtro.status} /> : null}</div>
      </div>
      <FiltrosDaLogistica status={filtro.status} protocolo={filtro.protocolo} />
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
                    <th>Desbloqueio</th>
                    <th>Situação</th>
                    <th>Rastreio</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={7} className={px('suave')}>
                        Nenhuma entrega nesta situação.
                      </td>
                    </tr>
                  ) : (
                    lista.dados.itens.map((r) => {
                      const selo = seloDoResgate(r.status)
                      const acao = acaoDoResgate(r.status)
                      return (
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
                                {b.modelo}
                              </span>
                            ))}
                          </td>
                          <td className={px('num')}>
                            {diaMesHora(r.em)}
                            <PrazoDaPostagem
                              status={r.status}
                              confirmadoEm={r.confirmado_em}
                              prazoAte={r.prazo_postagem_ate}
                            />
                          </td>
                          <td>
                            <span className={px('status', selo.classe)}>{selo.rotulo}</span>
                            {r.atrasado ? (
                              <>
                                {' '}
                                <span className={px('status status--erro')}>Atrasada</span>
                              </>
                            ) : null}
                          </td>
                          <td className={px('mono')}>{r.rastreio ?? '—'}</td>
                          <td className={px('dir')}>
                            {logistica ? (
                              <Link
                                className={px('botao botao--peq', !acao.destaque && 'botao--contorno')}
                                href={`/admin/resgates/${String(r.id)}`}
                                prefetch={false}
                              >
                                {acao.rotulo}
                              </Link>
                            ) : null}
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
              href={urlDaLogistica(filtro, lista.dados.proximo_cursor)}
              style={{ justifySelf: 'center' }}
            >
              Carregar mais
            </Link>
          )}
        </>
      )}
      <p className={px('mini suave')}>
        Prazo (regulamento 9.2): postagem em até 30 dias corridos da confirmação da faixa, contados de quando o brinde é
        liberado (com o endereço e o celular no perfil), sem custo de frete. Os brindes da mesma pessoa para o mesmo
        endereço vêm numa linha só (o selo "brindes"), para sair num envio só, respeitando o prazo que vence primeiro. A
        barra fica amarela com 7 dias ou menos e vermelha com 3.
      </p>
    </>
  )
}
