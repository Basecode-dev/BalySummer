import type { Metadata } from 'next'
import Link from 'next/link'
import estilos from '@/components/painel/painel.module.css'
import { CLASSE_DO_STATUS } from '@/components/painel/statusDoResgate'
import { Alerta } from '@/components/ui/Alerta'
import { Botao, LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { STATUS_DO_RESGATE } from '@baly/core/resgate/esquemas'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { lerEu, lerLogistica } from '@/lib/dados/equipe'
import { data, dataHora } from '@/lib/equipe/datas'
import { ehLogistica } from '@/lib/equipe/papeis'
import { rotulosDaLogistica, rotulosDoPainel } from '@/lib/mensagens'
import { filtroDaLogistica, urlDaLogistica } from '@/lib/equipe/logistica'

export const metadata: Metadata = { title: 'Resgates' }

/**
 * L1: a lista da logística (logística e gestão), por cursor, com filtro de status (inclusive os brindes que esperam
 * o endereço) e de protocolo, a origem, o prazo de postagem e o atraso (S-09). **Sem endereço.** A
 * logística abre o detalhe (leitura auditada, `prefetch={false}`) e, em `solicitado`, o botão é "Conferir"; para a
 * gestão a lista é só leitura. Parâmetros da URL: só status, protocolo e cursor (nada de dado pessoal).
 */
export default async function Resgates({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [busca, eu] = await Promise.all([searchParams, lerEu()])
  const papeis = eu.ok ? eu.dados.papeis : []
  const logistica = ehLogistica(papeis)
  const filtro = filtroDaLogistica(busca, logistica)
  const lista = await lerLogistica({
    ...(filtro.status === undefined ? {} : { status: filtro.status }),
    ...(filtro.protocolo === undefined ? {} : { protocolo: filtro.protocolo }),
    ...(filtro.cursor === undefined ? {} : { cursor: filtro.cursor }),
  })

  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDaLogistica.rotulo}</span>
          <h1>{rotulosDaLogistica.titulo}</h1>
        </div>
      </div>

      <form className={estilos.ferramentas} method="get" action="/admin/resgates">
        <div className={estilos.campo}>
          <label htmlFor="filtro-status">{rotulosDaLogistica.status}</label>
          <select id="filtro-status" name="status" className={estilos.entrada} defaultValue={filtro.status ?? 'todos'}>
            <option value="todos">{rotulosDaLogistica.todos}</option>
            {STATUS_DO_RESGATE.map((s: StatusDoResgate) => (
              <option key={s} value={s}>
                {rotulosDaLogistica.estados[s]}
              </option>
            ))}
          </select>
        </div>
        <div className={estilos.campo}>
          <label htmlFor="filtro-protocolo">{rotulosDaLogistica.protocolo}</label>
          <input
            id="filtro-protocolo"
            name="protocolo"
            className={estilos.entrada}
            placeholder="BALY-2026-000123"
            autoComplete="off"
            defaultValue={filtro.protocolo ?? ''}
          />
        </div>
        <Botao type="submit" variante="contorno">
          {rotulosDaLogistica.filtrar}
        </Botao>
      </form>

      {!lista.ok ? (
        <Alerta tipo="erro">{lista.mensagem}</Alerta>
      ) : (
        <section className={estilos.cartao}>
          {lista.dados.itens.length === 0 ? (
            <p className={estilos.vazio}>{rotulosDaLogistica.vazio}</p>
          ) : (
            <div className={estilos.rolagem}>
              <table className={estilos.tabela}>
                <thead>
                  <tr>
                    <th scope="col">{rotulosDaLogistica.protocolo}</th>
                    <th scope="col">{rotulosDaLogistica.participante}</th>
                    <th scope="col">{rotulosDaLogistica.premio}</th>
                    <th scope="col">{rotulosDaLogistica.origem}</th>
                    <th scope="col">{rotulosDaLogistica.data}</th>
                    <th scope="col">{rotulosDaLogistica.postagem_ate}</th>
                    <th scope="col">{rotulosDaLogistica.status}</th>
                    {logistica ? <th scope="col">{rotulosDoPainel.acoes}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.itens.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {logistica ? (
                          <Link href={`/admin/resgates/${String(r.id)}`} prefetch={false}>
                            {r.protocolo}
                          </Link>
                        ) : (
                          r.protocolo
                        )}
                      </td>
                      <td>{r.participante}</td>
                      <td className={estilos.quebra}>{r.premio.modelo}</td>
                      <td>{rotulosDaLogistica.origens[r.origem]}</td>
                      <td>{dataHora(r.em)}</td>
                      <td>
                        {r.prazo_postagem_ate === null ? '—' : data(r.prazo_postagem_ate)}
                        {r.atrasado ? (
                          <>
                            {' '}
                            <span className={classes(estilos.status, estilos.statusErro)}>
                              {rotulosDaLogistica.atrasado}
                            </span>
                          </>
                        ) : null}
                      </td>
                      <td>
                        <span className={classes(estilos.status, CLASSE_DO_STATUS[r.status])}>
                          {rotulosDaLogistica.estados[r.status]}
                        </span>
                      </td>
                      {logistica ? (
                        <td>
                          {r.status === 'entregue' || r.status === 'cancelado' ? null : (
                            <LinkBotao
                              href={`/admin/resgates/${String(r.id)}`}
                              pequeno
                              variante="contorno"
                              prefetch={false}
                            >
                              {r.status === 'solicitado' ? rotulosDaLogistica.conferir : rotulosDaLogistica.abrir}
                            </LinkBotao>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {lista.dados.proximo_cursor === null ? null : (
            <div>
              <LinkBotao href={urlDaLogistica(filtro, lista.dados.proximo_cursor)} variante="contorno" pequeno>
                {rotulosDaLogistica.proximos}
              </LinkBotao>
            </div>
          )}
        </section>
      )}
    </>
  )
}
