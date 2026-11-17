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
 * O pedido de resgate para o auditor conferir (auditoria_resgates, 10/11): o brinde e a faixa, os pontos do
 * participante, o nome completo, o CPF mascarado, o e-mail, o celular, o endereço com o ponto de referência e os
 * outros brindes da pessoa. **Leitura auditada** (`endereco_visto`, teto por hora): nada de recarregar sozinha. S-11:
 * se o titular trocou o endereço ou o celular depois da liberação (S-12: o brinde é liberado sozinho, sem confirmação
 * do participante), o sinal aparece no topo, e a confirmação do auditor exige ter aberto o pedido depois da troca
 * (senão `resgate_alterado`: abrir de novo).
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

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/conferencia">Auditar resgates</Link>
          </span>
          <h1 className={px('mono')}>{d.protocolo}</h1>
        </div>
        <span className={px('status status--alerta')}>Em conferência</span>
      </div>

      {p.situacao === 'ativo' ? null : (
        <Aviso tipo="erro">
          Conta {SITUACAO[p.situacao].toLowerCase()}: o pedido não pode seguir para a logística.
        </Aviso>
      )}
      {d.enderecos_outras_contas > 0 ? (
        <Aviso tipo="alerta">
          O mesmo endereço aparece em {d.enderecos_outras_contas}{' '}
          {d.enderecos_outras_contas === 1 ? 'outra conta' : 'outras contas'}.
        </Aviso>
      ) : null}
      {/* S-11: o titular (ou quem invadiu a conta) pode trocar o endereço e o celular do pedido em conferência. */}
      {d.dados_atualizados_em === null ? null : (
        <Aviso tipo="alerta">
          O participante alterou o endereço ou o celular deste pedido em {diaMesHora(d.dados_atualizados_em)}, depois da
          liberação. Confira com atenção; na dúvida, fale com ele pelo e-mail antes de confirmar.
        </Aviso>
      )}

      <div className={px('colunas colunas--meio')}>
        <div className={px('pilha')} style={g('20px')}>
          <section className={px('cartao pilha')} style={g('8px')}>
            <b>{d.premio.nome === d.premio.modelo ? d.premio.nome : `${d.premio.nome} · ${d.premio.modelo}`}</b>
            <p className={px('peq suave')}>
              Faixa de {d.pontos} pontos · o participante tem {p.acumulado} pontos ({p.cupons_aprovados}{' '}
              {p.cupons_aprovados === 1 ? 'cupom aprovado' : 'cupons aprovados'})
              {d.confirmado_em === null ? null : <> · liberado em {diaMesHora(d.confirmado_em)}</>}
            </p>
            {p.acumulado < d.pontos ? (
              <Aviso tipo="alerta">Os pontos do participante estão abaixo da faixa deste brinde.</Aviso>
            ) : null}
            <PrazoDaPostagem status={d.status} confirmadoEm={d.confirmado_em} prazoAte={d.prazo_postagem_ate} />
          </section>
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
          <AcoesDaConferencia id={d.id} protocolo={d.protocolo} />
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
                          <span className={px('mono')}>{o.protocolo}</span>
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
