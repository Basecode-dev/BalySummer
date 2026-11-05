import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { diaMes, diaMesAno } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { AcoesDoResgate } from '@/components/painel/AcoesDoResgate'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { SELO_DO_RESGATE } from '@/components/painel/statusDoResgate'
import { etapasDaEntrega, imagemDaFaixa } from '@/lib/cartela/recompensas'
import { lerResgate } from '@/lib/dados/equipe'
import { preencher, rotulosDaLogistica } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Entrega' }

const ID = /^[1-9]\d{0,11}$/
const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * L2 a L5, portada 1:1 do `admin-resgate.html` do colega: o detalhe para a conferência e o despacho (só logística).
 * **Única tela com endereço**: cada carga vai para a auditoria (`endereco_visto`) e conta no teto de 120 por hora, por
 * isso nada de recarregar sozinha. Os cupons validados do participante ajudam a conferir; "Carregar mais" segue o
 * cursor deles.
 */
export default async function DetalheDaEntrega({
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
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>
              <Link href="/admin/resgates">Entregas</Link>
            </span>
            <h1>Entrega</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {r.mensagem} <Link href="/admin/resgates">Voltar à lista</Link>
        </Aviso>
      </>
    )
  }

  const d = r.dados
  const e = d.endereco
  const selo = SELO_DO_RESGATE[d.status]
  const desbloqueio = d.eventos[0]?.em ?? null
  const imagem = imagemDaFaixa(d.pontos, null)
  const etapas = etapasDaEntrega(d.status, desbloqueio ?? '', d.eventos).map((etapa, i) =>
    i === 1 ? { ...etapa, rotulo: 'Endereço' } : etapa,
  )

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/resgates">Entregas</Link>
          </span>
          <h1 className={px('mono')}>{d.protocolo}</h1>
        </div>
        <span className={px('status', selo.classe)}>{selo.rotulo}</span>
      </div>

      {d.atrasado && d.prazo_postagem_ate !== null ? (
        <Aviso tipo="erro">
          {preencher(rotulosDaLogistica.prazo_vencido, { data: diaMesAno(d.prazo_postagem_ate) })}
        </Aviso>
      ) : null}
      {d.status === 'aguardando_endereco' ? (
        <Aviso tipo="alerta">{rotulosDaLogistica.aguardando_endereco_dica}</Aviso>
      ) : null}
      {d.enderecos_outras_contas > 0 ? (
        <Aviso tipo="alerta">
          {preencher(rotulosDaLogistica.endereco_outras_contas, { n: d.enderecos_outras_contas })}
        </Aviso>
      ) : null}

      <div className={px('colunas colunas--meio')}>
        <div className={px('pilha')} style={g('20px')}>
          <section className={px('cartao linha')} style={{ ...g('16px'), flexWrap: 'nowrap' }}>
            {imagem === null ? null : (
              <img
                src={imagem}
                alt=""
                width={72}
                height={72}
                style={{
                  width: 72,
                  height: 72,
                  objectFit: 'contain',
                  background: '#fbf8ea',
                  borderRadius: 8,
                  padding: 4,
                }}
              />
            )}
            <div>
              <b>{d.premio.nome === d.premio.modelo ? d.premio.nome : `${d.premio.nome} · ${d.premio.modelo}`}</b>
              <p className={px('peq suave')}>
                Faixa de {d.pontos} pontos
                {desbloqueio === null ? null : <> · desbloqueada em {diaMes(desbloqueio)}</>}
                {d.prazo_postagem_ate === null ? null : <> · entregar até {diaMesAno(d.prazo_postagem_ate)}</>}
                {d.rastreio === null ? null : (
                  <>
                    {' '}
                    · rastreio <span className={px('mono')}>{d.rastreio}</span>
                  </>
                )}
              </p>
            </div>
          </section>
          <section className={px('cartao pilha')} style={g('12px')}>
            <div className={px('linha entre')}>
              <h2>Destinatário</h2>
              <span className={px('cadeado')}>
                <Icone nome="cadeado" />
                só logística
              </span>
            </div>
            <dl className={px('dados')}>
              <dt>Nome</dt>
              <dd>{d.destinatario}</dd>
              <dt>Endereço</dt>
              <dd>
                {e === null
                  ? d.status === 'aguardando_endereco'
                    ? 'Aguardando endereço'
                    : rotulosDaLogistica.endereco_indisponivel
                  : `${e.logradouro}, ${e.numero}${e.complemento === null || e.complemento === '' ? '' : `, ${e.complemento}`} · ${e.bairro} · ${e.cidade}/${e.uf} · ${e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`}
              </dd>
            </dl>
            <p className={px('mini suave')}>Cada leitura do endereço fica registrada na auditoria.</p>
          </section>
          <section className={px('cartao pilha')} style={g('12px')}>
            <h2>Andamento</h2>
            <ol className={px('tempo')}>
              {etapas.map((etapa) => (
                <li key={etapa.rotulo} data-feito={etapa.feita ? '' : undefined}>
                  {etapa.rotulo}
                  {etapa.em === null || etapa.em === '' ? null : <small>{diaMes(etapa.em)}</small>}
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className={px('pilha')} style={g('20px')}>
          <section className={px('cartao pilha')} style={g('10px')}>
            <h2>Cupons validados do participante</h2>
            <p className={px('peq suave')}>Pontos que levaram à faixa de {d.pontos}.</p>
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <thead>
                  <tr>
                    <th>Protocolo</th>
                    <th>Compra</th>
                    <th>Loja</th>
                    <th className={px('dir')}>Pts</th>
                    <th>Validado</th>
                  </tr>
                </thead>
                <tbody>
                  {d.cupons_aprovados.itens.map((c) => (
                    <tr key={c.protocolo}>
                      <td className={px('mono')}>{c.protocolo}</td>
                      <td>{c.emissao}</td>
                      <td>{c.loja.nome ?? c.loja.cnpj}</td>
                      <td className={px('dir')}>{c.pontos}</td>
                      <td>{c.aprovado_em === null ? '—' : diaMes(c.aprovado_em)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.cupons_aprovados.proximo_cursor === null ? null : (
              <div>
                <Link
                  className={px('botao botao--contorno botao--peq')}
                  href={`/admin/resgates/${String(d.id)}?cursor=${encodeURIComponent(d.cupons_aprovados.proximo_cursor)}`}
                  prefetch={false}
                >
                  Carregar mais
                </Link>
              </div>
            )}
          </section>
          <AcoesDoResgate
            id={d.id}
            protocolo={d.protocolo}
            status={d.status}
            origem={d.origem}
            temRastreio={d.rastreio !== null}
          />
        </div>
      </div>
    </>
  )
}
