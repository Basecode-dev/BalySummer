import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { diaMes, diaMesAno } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { AcoesDoEnvio } from '@/components/painel/AcoesDoEnvio'
import { AcoesDoResgate } from '@/components/painel/AcoesDoResgate'
import { Aviso } from '@/components/painel/Aviso'
import { PrazoDaPostagem } from '@/components/painel/PrazoDaPostagem'
import { px } from '@/components/painel/colega'
import { seloDoResgate } from '@/components/painel/statusDoResgate'
import { etapasDaEntrega, imagemDaFaixa } from '@/lib/cartela/recompensas'
import { lerEnvio, lerResgate } from '@/lib/dados/equipe'
import { preencher, rotulosDaLogistica } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Entrega' }

const ID = /^[1-9]\d{0,11}$/
const CURSOR = /^[A-Za-z0-9_-]{1,64}$/

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * L2 a L5, portada 1:1 do `admin-resgate.html` do colega: o detalhe para a conferência e o despacho (só logística).
 * **Única tela com endereço**: cada carga vai para a auditoria (`endereco_visto`) e conta no teto de 120 por hora, por
 * isso nada de recarregar sozinha. Os cupons validados do participante ajudam a conferir; "Carregar mais" segue o
 * cursor deles. 10/11 (pedido da logística): o celular, o ponto de referência, a barra do prazo e os outros brindes
 * da mesma pessoa (para juntar num envio só). S-22 (P-346): com mais de um brinde no envio (os da pessoa para o mesmo
 * endereço; enviados, o mesmo rastreio), o quadro "Neste envio" com o passo para todos; o passo de um brinde só sai
 * das Ações. O envio não tem endereço (leitura sem auditoria).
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
  const [r, envio] = await Promise.all([lerResgate(Number(id), cursor), lerEnvio(Number(id))])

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
  const referencia = e?.referencia ?? null
  const selo = seloDoResgate(d.status)
  const desbloqueio = d.eventos[0]?.em ?? null
  const imagem = imagemDaFaixa(d.pontos, null)
  // S-12: as mesmas etapas do participante e do rodapé das Ações (Desbloqueada → Em conferência → Separada → Enviada →
  // Entregue ou Não entregue).
  const etapas = etapasDaEntrega(d.status, desbloqueio ?? '', d.eventos)
  // S-12: concedido, aguardando o endereço e o celular no perfil (`aguardando_endereco` é o nome antigo).
  const aguardando = d.status === 'disponivel' || d.status === 'aguardando_endereco'
  // S-22: o envio do brinde, quando junta mais de um. Se o envio não abre, o passo de um brinde só também não aparece
  // (a logística tenta de novo), para não separar e enviar um a um sem querer.
  const doEnvio = envio.ok && envio.dados.brindes.length > 1 ? envio.dados : null
  const envioFalhou = !envio.ok
  const noEnvio = new Set(doEnvio?.brindes.map((b) => b.id) ?? [])
  const outros = d.outros_brindes.filter((o) => !noEnvio.has(o.id))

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
      {aguardando ? <Aviso tipo="alerta">{rotulosDaLogistica.aguardando_endereco_dica}</Aviso> : null}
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
            <div style={{ flex: 1 }}>
              <b>{d.premio.nome === d.premio.modelo ? d.premio.nome : `${d.premio.nome} · ${d.premio.modelo}`}</b>
              {d.modelo_escolhido === null ? null : (
                <p className={px('peq')}>
                  Modelo separado: <b>{d.modelo_escolhido.nome}</b>
                </p>
              )}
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
                {d.rastreio_url === null ? null : (
                  <>
                    {' '}
                    ·{' '}
                    <a href={d.rastreio_url} target="_blank" rel="noopener noreferrer">
                      link de rastreio ({new URL(d.rastreio_url).hostname})
                    </a>
                  </>
                )}
              </p>
              <PrazoDaPostagem status={d.status} confirmadoEm={d.confirmado_em} prazoAte={d.prazo_postagem_ate} />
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
              <dt>CPF</dt>
              <dd className={px('mono')}>{d.cpf}</dd>
              <dt>Endereço</dt>
              <dd>
                {e === null
                  ? aguardando
                    ? 'Aguardando endereço'
                    : rotulosDaLogistica.endereco_indisponivel
                  : `${e.logradouro}, ${e.numero}${e.complemento === null || e.complemento === '' ? '' : `, ${e.complemento}`} · ${e.bairro} · ${e.cidade}/${e.uf} · ${e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`}
              </dd>
              {referencia === null ? null : (
                <>
                  <dt>Referência</dt>
                  <dd>{referencia}</dd>
                </>
              )}
              <dt>Celular</dt>
              <dd className={d.celular === null ? undefined : px('mono')}>{d.celular ?? 'Não cadastrado'}</dd>
            </dl>
            <p className={px('mini suave')}>Cada leitura do endereço fica registrada na auditoria.</p>
          </section>
          {outros.length === 0 ? null : (
            <section className={px('cartao pilha')} style={g('12px')}>
              <h2>Outros brindes desta pessoa</h2>
              <p className={px('peq suave')}>
                Em outra situação ou para outro endereço: seguem em outro envio, cada um no seu prazo.
              </p>
              <div className={px('lista')}>
                {outros.map((o) => {
                  const seloDoOutro = seloDoResgate(o.status)
                  return (
                    <div key={o.id} className={px('item')}>
                      <div>
                        <b>{o.modelo}</b>
                        <p className={px('mini suave')}>
                          <Link className={px('mono')} href={`/admin/resgates/${String(o.id)}`} prefetch={false}>
                            {o.protocolo}
                          </Link>
                          {o.prazo_postagem_ate === null ? null : <> · postar até {diaMes(o.prazo_postagem_ate)}</>}
                        </p>
                      </div>
                      <span className={px('status', seloDoOutro.classe)}>{seloDoOutro.rotulo}</span>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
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
          {envioFalhou ? <Aviso tipo="erro">{envio.mensagem} Recarregue a página para ver o envio.</Aviso> : null}
          {doEnvio === null ? null : (
            <AcoesDoEnvio
              brindes={doEnvio.brindes.map((b) => ({
                id: b.id,
                protocolo: b.protocolo,
                status: b.status,
                por_modelo: b.por_modelo,
                entrega: b.entrega,
                rotulo: `${b.premio.modelo} · faixa de ${String(b.pontos)}`,
              }))}
              modelos={doEnvio.modelos_disponiveis}
            />
          )}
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
            noEnvio={doEnvio !== null || envioFalhou}
            id={d.id}
            protocolo={d.protocolo}
            status={d.status}
            origem={d.origem}
            temRastreio={d.rastreio !== null}
            rastreio={d.rastreio}
            rastreioUrl={d.rastreio_url}
            porModelo={d.por_modelo}
            modelos={d.modelos_disponiveis}
          />
        </div>
      </div>
    </>
  )
}
