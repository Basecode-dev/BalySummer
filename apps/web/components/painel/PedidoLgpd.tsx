import type { CSSProperties } from 'react'
import Link from 'next/link'
import type { SaidaLgpdVer, TravaDaExclusao } from '@baly/core/admin'
import { diaMes, diaMesHora } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { prazoNaGestao, situacaoNaGestao } from '@/lib/lgpd/gestao'
import type { MotivoDaRespostaNaTela } from '@/lib/lgpd/gestao'
import { mensagem, preencher, rotulosDaLgpd as r } from '@/lib/mensagens'
import { AcoesDoPedidoLgpd } from './AcoesDoPedidoLgpd'
import { Aviso } from './Aviso.tsx'
import { px } from './colega.ts'

/**
 * O pedido LGPD (S-10, 12/11), no traço das páginas de pedido do painel (`cabeca`, `colunas--meio`, cartão com
 * `dados`): o cartão do pedido (tipo, situação, aberto em, prazo, quem atendeu e quando; no acesso liberado, até
 * quando e se já foi baixado; na exclusão feita, o fim do acesso; no respondido, o motivo), o que trava a exclusão
 * (`travas` do núcleo, só protocolos) e as ações. Nenhum dado pessoal do titular: nem nome, nem CPF, nem e-mail.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

function Protocolos({ lista }: { readonly lista: readonly string[] }) {
  return (
    <>
      {lista.map((protocolo, i) => (
        <span key={protocolo}>
          {i === 0 ? ' ' : ', '}
          <span className={px('mono')}>{protocolo}</span>
        </span>
      ))}
    </>
  )
}

function Trava({ trava }: { readonly trava: TravaDaExclusao }) {
  switch (trava.tipo) {
    case 'conta':
      return (
        <Aviso tipo="erro">
          {mensagem(trava.conta === 'sinalizada' ? 'exclusao_conta_sinalizada' : 'exclusao_conta_bloqueada')}
        </Aviso>
      )
    case 'acesso_pendente':
      return (
        <Aviso tipo="alerta">
          {r.trava_acesso}{' '}
          <Link className={px('mono')} href={`/admin/lgpd/${trava.protocolo}`} prefetch={false}>
            {trava.protocolo}
          </Link>
          . {r.trava_acesso_fazer}
        </Aviso>
      )
    case 'cupons_na_fila':
      return (
        <Aviso tipo="alerta">
          {r.trava_cupons}
          <Protocolos lista={trava.protocolos} />
          {trava.mais > 0 ? ` ${preencher(r.trava_cupons_mais, { n: trava.mais })}` : null}. {r.trava_cupons_fazer}
        </Aviso>
      )
    case 'brindes_a_caminho':
      return (
        <Aviso tipo="alerta">
          {r.trava_brindes}
          <Protocolos lista={trava.protocolos} />. {r.trava_brindes_fazer}
        </Aviso>
      )
  }
}

export function PedidoLgpd({
  pedido: d,
  motivos,
}: {
  readonly pedido: SaidaLgpdVer
  readonly motivos: readonly MotivoDaRespostaNaTela[]
}) {
  // No detalhe, "a concluir" é a ação que o núcleo oferece (exclusão feita com o acesso ainda aberto), como na lista.
  const situacao = situacaoNaGestao({ ...d, a_concluir: d.acoes.concluir_exclusao })
  const prazo = prazoNaGestao(d)
  const travas = d.travas
  const respondido = d.status === 'respondido'
  const motivo = d.resposta_motivo === null ? null : motivos.find((m) => m.codigo === d.resposta_motivo)
  const acessoLiberado = d.tipo === 'acesso' && d.status === 'executado' && d.disponivel_ate !== null
  const exclusaoFeita = d.tipo === 'exclusao' && d.status === 'executado'

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/lgpd">{r.voltar_a_lista}</Link>
          </span>
          <h1 className={px('mono')}>{d.protocolo}</h1>
        </div>
        <span className={px('status', situacao.classe)}>{situacao.rotulo}</span>
      </div>

      <div className={px('colunas colunas--meio')}>
        <section className={px('cartao pilha')} style={g('12px')}>
          <div className={px('linha entre')}>
            <h2>{r.pedido}</h2>
            <span className={px('cadeado')}>
              <Icone nome="cadeado" />
              auditado
            </span>
          </div>
          <dl className={px('dados')}>
            <dt>{r.tipo}</dt>
            <dd>{d.tipo === 'acesso' ? r.tipo_acesso : r.tipo_exclusao}</dd>
            <dt>{r.situacao}</dt>
            <dd>{situacao.rotulo}</dd>
            <dt>{r.aberto_em}</dt>
            <dd>{diaMesHora(d.em)}</dd>
            <dt>{r.prazo}</dt>
            <dd>
              {prazo.classe === null ? prazo.texto : <span className={px('status', prazo.classe)}>{prazo.texto}</span>}
            </dd>
            {d.executado_em === null ? null : (
              <>
                <dt>{respondido ? r.respondido_em : r.atendido_em}</dt>
                <dd>
                  {diaMesHora(d.executado_em)}
                  {d.executado_por_nome === null ? null : ` · ${preencher(r.por, { nome: d.executado_por_nome })}`}
                </dd>
              </>
            )}
            {!acessoLiberado || d.disponivel_ate === null ? null : (
              <>
                <dt>{r.disponivel_ate}</dt>
                <dd>{diaMes(d.disponivel_ate)}</dd>
                <dt>{r.download}</dt>
                <dd>
                  {d.baixado_em === null
                    ? r.ainda_nao_baixado
                    : preencher(r.baixado_em, { data: diaMes(d.baixado_em) })}
                </dd>
              </>
            )}
            {!exclusaoFeita ? null : (
              <>
                <dt>{r.acesso_da_conta}</dt>
                <dd>
                  {d.login_encerrado_em === null
                    ? r.ainda_nao_encerrado
                    : preencher(r.encerrado_em, { data: diaMesHora(d.login_encerrado_em) })}
                </dd>
              </>
            )}
            {motivo === null || motivo === undefined ? null : (
              <>
                <dt>{r.motivo}</dt>
                <dd>
                  <b>{r.motivos[motivo.codigo]}</b>
                  <br />
                  {motivo.texto}
                </dd>
              </>
            )}
          </dl>
          <p className={px('mini suave')}>{r.sem_dados_pessoais}</p>
        </section>

        <div className={px('pilha')} style={g('20px')}>
          {travas.length === 0 ? null : (
            <section className={px('cartao pilha')} style={g('12px')}>
              <h2>{r.travas}</h2>
              {travas.map((trava) => (
                <Trava key={trava.tipo} trava={trava} />
              ))}
            </section>
          )}
          <AcoesDoPedidoLgpd
            protocolo={d.protocolo}
            acoes={d.acoes}
            brindesACancelar={d.brindes_a_cancelar}
            brindesEntregues={d.brindes_entregues}
            motivos={motivos}
          />
        </div>
      </div>
    </>
  )
}
