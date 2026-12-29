import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { diaMes, diaMesHora } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { AcoesDaConferencia } from '@/components/painel/AcoesDaConferencia'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { PrazoDaPostagem } from '@/components/painel/PrazoDaPostagem'
import { seloDoResgate } from '@/components/painel/statusDoResgate'
import { lerPedido } from '@/lib/dados/equipe'

export const metadata: Metadata = { title: 'Conferir pedido' }

const ID = /^[1-9]\d{0,11}$/

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const SITUACAO = { ativo: 'Ativa', sinalizado: 'Sinalizada', bloqueado: 'Bloqueada' } as const

/**
 * O pedido de resgate para conferir (auditoria_resgates, 10/11): o brinde e a faixa, os pontos do participante, o nome
 * completo, o CPF mascarado, o e-mail, o celular, o endereço com o ponto de referência e os outros brindes da pessoa.
 * **Leitura auditada** (`endereco_visto`, teto por hora): nada de recarregar sozinha. S-11: se o titular trocou o
 * endereço ou o celular depois da liberação (S-12: o brinde é liberado sozinho, sem confirmação do participante), o
 * sinal aparece no topo, e a confirmação exige ter aberto o pedido depois da troca (senão `resgate_alterado`: abrir
 * de novo). S-21 (P-346): o pedido é o **grupo** do brinde (os da pessoa em conferência no mesmo endereço), com cada
 * brinde, a faixa e o prazo; confirmar e devolver valem para todos.
 */
export default async function ConferirPedido({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!ID.test(id)) notFound()
  const r = await lerPedido(Number(id))

  if (!r.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>
              <Link href="/admin/conferencia">Auditar resgates</Link>
            </span>
            <h1>Pedido</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {r.mensagem} <Link href="/admin/conferencia">Voltar à lista</Link>
        </Aviso>
      </>
    )
  }

  const d = r.dados
  const p = d.participante
  const e = d.endereco
  const referencia = e?.referencia ?? null
  const varios = d.brindes.length > 1
  // S-11: a última troca do endereço ou do celular depois da liberação, entre os brindes do grupo.
  const trocas = d.brindes.flatMap((b) => (b.dados_atualizados_em === null ? [] : [b.dados_atualizados_em]))
  const ultimaTroca = trocas.length === 0 ? null : trocas.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b))
  const nomeDoPremio = (b: { readonly premio: { readonly nome: string; readonly modelo: string } }) =>
    b.premio.nome === b.premio.modelo ? b.premio.nome : `${b.premio.nome} · ${b.premio.modelo}`

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/conferencia">Auditar resgates</Link>
          </span>
          <h1 className={varios ? undefined : px('mono')}>
            {varios ? `${String(d.brindes.length)} pedidos de ${p.nome}` : (d.brindes[0]?.protocolo ?? 'Pedido')}
          </h1>
        </div>
        <span className={px('status status--alerta')}>Em conferência</span>
      </div>

      {p.situacao === 'ativo' ? null : (
        <Aviso tipo="erro">
          Conta {SITUACAO[p.situacao].toLowerCase()}: {varios ? 'os pedidos não podem' : 'o pedido não pode'} seguir
          para a logística.
        </Aviso>
      )}
      {d.enderecos_outras_contas > 0 ? (
        <Aviso tipo="alerta">
          O mesmo endereço aparece em {d.enderecos_outras_contas}{' '}
          {d.enderecos_outras_contas === 1 ? 'outra conta' : 'outras contas'}.
        </Aviso>
      ) : null}
      {/* S-11: o titular (ou quem invadiu a conta) pode trocar o endereço e o celular do pedido em conferência. */}
      {ultimaTroca === null ? null : (
        <Aviso tipo="alerta">
          O participante alterou o endereço ou o celular {varios ? 'destes pedidos' : 'deste pedido'} em{' '}
          {diaMesHora(ultimaTroca)}, depois da liberação. Confira com atenção; na dúvida, fale com ele pelo e-mail antes
          de confirmar.
        </Aviso>
      )}

      <div className={px('colunas colunas--meio')}>
        <div className={px('pilha')} style={g('20px')}>
          {varios ? (
            <p className={px('peq suave')}>
              {d.brindes.length} brindes da mesma pessoa para o mesmo endereço: confira e confirme juntos, para a
              logística enviar tudo de uma vez, ou marque só os que vão agora.
            </p>
          ) : null}
          {d.brindes.map((b) => (
            <section key={b.id} className={px('cartao pilha')} style={g('8px')}>
              <b>{nomeDoPremio(b)}</b>
              <p className={px('peq suave')}>
                {varios ? (
                  <>
                    <span className={px('mono')}>{b.protocolo}</span> ·{' '}
                  </>
                ) : null}
                Faixa de {b.pontos} pontos · o participante tem {p.acumulado} pontos ({p.cupons_aprovados}{' '}
                {p.cupons_aprovados === 1 ? 'cupom aprovado' : 'cupons aprovados'})
                {b.confirmado_em === null ? null : <> · liberado em {diaMesHora(b.confirmado_em)}</>}
              </p>
              {p.acumulado < b.pontos ? (
                <Aviso tipo="alerta">Os pontos do participante estão abaixo da faixa deste brinde.</Aviso>
              ) : null}
              <PrazoDaPostagem status={b.status} confirmadoEm={b.confirmado_em} prazoAte={b.prazo_postagem_ate} />
            </section>
          ))}
          <section className={px('cartao pilha')} style={g('12px')}>
            <div className={px('linha entre')}>
              <h2>Participante e entrega</h2>
              <span className={px('cadeado')}>
                <Icone nome="cadeado" />
                auditado
              </span>
            </div>
            <dl className={px('dados')}>
              <dt>Nome</dt>
              <dd>{p.nome}</dd>
              <dt>CPF</dt>
              <dd className={px('mono')}>{p.cpf}</dd>
              <dt>E-mail</dt>
              <dd>{p.email ?? 'Não cadastrado'}</dd>
              <dt>Celular</dt>
              <dd className={p.celular === null ? undefined : px('mono')}>{p.celular ?? 'Não cadastrado'}</dd>
              <dt>Endereço</dt>
              <dd>
                {e === null
                  ? 'Não foi possível ler o endereço'
                  : `${e.logradouro}, ${e.numero}${e.complemento === null || e.complemento === '' ? '' : `, ${e.complemento}`} · ${e.bairro} · ${e.cidade}/${e.uf} · ${e.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`}
              </dd>
              {referencia === null ? null : (
                <>
                  <dt>Referência</dt>
                  <dd>{referencia}</dd>
                </>
              )}
              <dt>Conta</dt>
              <dd>
                {SITUACAO[p.situacao]} · criada há {p.conta_dias} dias
              </dd>
            </dl>
            <p className={px('mini suave')}>Cada abertura deste pedido fica registrada na auditoria.</p>
          </section>
        </div>
        <div className={px('pilha')} style={g('20px')}>
          <AcoesDaConferencia
            brindes={d.brindes.map((b) => ({
              id: b.id,
              protocolo: b.protocolo,
              rotulo: `${b.premio.modelo} · faixa de ${String(b.pontos)}`,
            }))}
          />
          {d.outros_brindes.length === 0 ? null : (
            <section className={px('cartao pilha')} style={g('12px')}>
              <h2>Outros brindes desta pessoa</h2>
              <div className={px('lista')}>
                {d.outros_brindes.map((o) => {
                  const selo = seloDoResgate(o.status)
                  return (
                    <div key={o.id} className={px('item')}>
                      <div>
                        <b>{o.modelo}</b>
                        <p className={px('mini suave')}>
                          {/* Em conferência fora do grupo (outro endereço): abre o grupo dele. */}
                          {o.status === 'solicitado' ? (
                            <Link className={px('mono')} href={`/admin/conferencia/${String(o.id)}`} prefetch={false}>
                              {o.protocolo}
                            </Link>
                          ) : (
                            <span className={px('mono')}>{o.protocolo}</span>
                          )}
                          {o.prazo_postagem_ate === null ? null : <> · postar até {diaMes(o.prazo_postagem_ate)}</>}
                        </p>
                      </div>
                      <span className={px('status', selo.classe)}>{selo.rotulo}</span>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
