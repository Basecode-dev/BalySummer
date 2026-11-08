import type { Metadata } from 'next'
import Link from 'next/link'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { FiltrosDaLogistica } from '@/components/painel/FiltrosDaLogistica'
import { acaoDoResgate, seloDoResgate } from '@/components/painel/statusDoResgate'
import { diaMes, diaMesHora } from '@/components/app/datas'
import { lerEu, lerLogistica } from '@/lib/dados/equipe'
import { filtroDaLogistica, urlDaLogistica } from '@/lib/equipe/logistica'
import { ehLogistica } from '@/lib/equipe/papeis'

export const metadata: Metadata = { title: 'Entregas' }

/**
 * L1, portada 1:1 do `admin-resgates.html` do colega: a lista da logística (logística e gestão), por cursor, com o
 * filtro de situação e de protocolo, o prazo de postagem ("postar até") e o atraso (S-09). **Sem endereço.** A
 * logística abre o detalhe (leitura auditada, `prefetch={false}`) pelo botão do próximo passo; para a gestão a lista é
 * só leitura. Parâmetros da URL: só status, protocolo e cursor (nada de dado pessoal).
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
        <div className={px('linha')} />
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
                          <td className={px('mono')}>{r.protocolo}</td>
                          <td>{r.participante}</td>
                          <td>{r.premio.modelo}</td>
                          <td className={px('num')}>
                            {diaMesHora(r.em)}
                            {r.prazo_postagem_ate === null ? null : (
                              <>
                                <br />
                                <span className={px('mini suave')}>postar até {diaMes(r.prazo_postagem_ate)}</span>
                              </>
                            )}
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
        Prazo (regulamento 9.2): postagem em até 30 dias corridos a partir da confirmação do resgate pelo participante,
        sem custo de frete. Entregas podem ser agrupadas, respeitando o prazo de cada recompensa.
      </p>
    </>
  )
}
