import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AcoesDoResgate } from '@/components/painel/AcoesDoResgate'
import estilos from '@/components/painel/painel.module.css'
import { CLASSE_DO_STATUS } from '@/components/painel/statusDoResgate'
import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { lerResgate } from '@/lib/dados/equipe'
import { data, dataHora, numero } from '@/lib/equipe/datas'
import { preencher, rotulosDaLogistica } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Resgate' }

const ID = /^[1-9]\d{0,11}$/
const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

/**
 * L2 a L5: o detalhe para a conferência e o despacho (só logística). **Única tela com endereço**: cada carga vai para
 * a auditoria (`endereco_visto`) e conta no teto de 120 por hora, por isso nada de recarregar sozinha. Os cupons
 * aprovados do participante ajudam a conferir; "Ver os próximos" segue o cursor deles.
 */
export default async function DetalheDoResgate({
  params,
  searchParams,
}: {
  readonly params: Promise<{ id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, busca] = await Promise.all([params, searchParams])
  if (!ID.test(id)) notFound()
  const cursor = typeof busca.cursor === 'string' && CURSOR.test(busca.cursor) ? busca.cursor : undefined
  const r = await lerResgate(Number(id), cursor)

  if (!r.ok) {
    return (
      <section className={estilos.cartao}>
        <Alerta tipo="erro">{r.mensagem}</Alerta>
        <div>
          <LinkBotao href="/admin/resgates" variante="contorno">
            {rotulosDaLogistica.voltar_a_lista}
          </LinkBotao>
        </div>
      </section>
    )
  }

  const d = r.dados
  const e = d.endereco
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>
            <Link href="/admin/resgates">{rotulosDaLogistica.rotulo}</Link>
          </span>
          <h1>{d.protocolo}</h1>
        </div>
        <span className={classes(estilos.status, CLASSE_DO_STATUS[d.status])}>
          {rotulosDaLogistica.estados[d.status]}
        </span>
      </div>

      {d.atrasado && d.prazo_postagem_ate !== null ? (
        <Alerta tipo="erro">{preencher(rotulosDaLogistica.prazo_vencido, { data: data(d.prazo_postagem_ate) })}</Alerta>
      ) : null}
      {d.status === 'aguardando_endereco' ? <Alerta>{rotulosDaLogistica.aguardando_endereco_dica}</Alerta> : null}

      {d.enderecos_outras_contas > 0 ? (
        <Alerta tipo="atencao">
          {preencher(rotulosDaLogistica.endereco_outras_contas, { n: d.enderecos_outras_contas })}
        </Alerta>
      ) : null}

      <section className={estilos.cartao} aria-labelledby="titulo-entrega">
        <h2 id="titulo-entrega">{rotulosDaLogistica.entrega}</h2>
        <dl className={estilos.dados}>
          <dt>{rotulosDaLogistica.premio}</dt>
          <dd>
            {d.premio.nome} · {d.premio.modelo} · {numero(d.pontos)} pts
          </dd>
          <dt>{rotulosDaLogistica.origem}</dt>
          <dd>{rotulosDaLogistica.origens[d.origem]}</dd>
          {d.prazo_postagem_ate === null ? null : (
            <>
              <dt>{rotulosDaLogistica.postagem_ate}</dt>
              <dd>{data(d.prazo_postagem_ate)}</dd>
            </>
          )}
          <dt>{rotulosDaLogistica.destinatario}</dt>
          <dd>{d.destinatario}</dd>
          <dt>{rotulosDaLogistica.endereco}</dt>
          <dd>
            {e === null ? (
              d.status === 'aguardando_endereco' ? (
                rotulosDaLogistica.estados.aguardando_endereco
              ) : (
                rotulosDaLogistica.endereco_indisponivel
              )
            ) : (
              <>
                {e.logradouro}, {e.numero}
                {e.complemento === null || e.complemento === '' ? '' : ` · ${e.complemento}`}
                <br />
                {e.bairro} · {e.cidade}/{e.uf} · CEP {e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}
              </>
            )}
          </dd>
          {d.rastreio === null ? null : (
            <>
              <dt>{rotulosDaLogistica.rastreio}</dt>
              <dd className={estilos.mono}>{d.rastreio}</dd>
            </>
          )}
        </dl>
      </section>

      <AcoesDoResgate
        id={d.id}
        protocolo={d.protocolo}
        status={d.status}
        origem={d.origem}
        temRastreio={d.rastreio !== null}
      />

      <section className={estilos.cartao} aria-labelledby="titulo-eventos">
        <h2 id="titulo-eventos">{rotulosDaLogistica.andamento}</h2>
        <ol className={estilos.pilha}>
          {d.eventos.map((ev, i) => (
            <li key={`${ev.status}-${String(i)}`}>
              <b>{rotulosDaLogistica.estados[ev.status]}</b> · {dataHora(ev.em)}
              {ev.por === null ? '' : ` · ${ev.por}`}
            </li>
          ))}
        </ol>
      </section>

      <section className={estilos.cartao} aria-labelledby="titulo-cupons">
        <h2 id="titulo-cupons">{rotulosDaLogistica.cupons_aprovados}</h2>
        {d.cupons_aprovados.itens.length === 0 ? (
          <p className={estilos.suave}>{rotulosDaLogistica.sem_cupons}</p>
        ) : (
          <div className={estilos.rolagem}>
            <table className={estilos.tabela}>
              <thead>
                <tr>
                  <th scope="col">{rotulosDaLogistica.protocolo}</th>
                  <th scope="col">{rotulosDaLogistica.emissao}</th>
                  <th scope="col">{rotulosDaLogistica.loja}</th>
                  <th scope="col" className={estilos.dir}>
                    Pts
                  </th>
                  <th scope="col">{rotulosDaLogistica.aprovado_em}</th>
                </tr>
              </thead>
              <tbody>
                {d.cupons_aprovados.itens.map((c) => (
                  <tr key={c.protocolo}>
                    <td>{c.protocolo}</td>
                    <td>{c.emissao}</td>
                    <td className={estilos.quebra}>
                      {c.loja.nome ?? c.loja.cnpj} · {c.loja.uf}
                    </td>
                    <td className={estilos.dir}>{c.pontos}</td>
                    <td>{c.aprovado_em === null ? '—' : dataHora(c.aprovado_em)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.cupons_aprovados.proximo_cursor === null ? null : (
          <div>
            <LinkBotao
              href={`/admin/resgates/${String(d.id)}?cursor=${encodeURIComponent(d.cupons_aprovados.proximo_cursor)}`}
              variante="contorno"
              pequeno
              prefetch={false}
            >
              {rotulosDaLogistica.proximos}
            </LinkBotao>
          </div>
        )}
      </section>
    </>
  )
}
