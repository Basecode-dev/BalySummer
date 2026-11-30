import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import { REGEX_PROTOCOLO_DO_CUPOM } from '@baly/core/leituras/esquemas'
import type { SaidaCupomDoParticipante } from '@baly/core/leituras/esquemas'
import { cx } from '@/components/app/colega'
import { diaMesAno, hora } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { estadoDoCupom } from '@/components/app/telaDoCupom'
import { linkDoSuporte } from '@/lib/cupom/suporte'
import { lerCupomDoParticipante, lerRegras } from '@/lib/dados/participante'
import { preencher, rotulosDoCupomDoParticipante as r, rotulosDoParticipante } from '@/lib/mensagens'
import { urlDeAtendimento } from '@/lib/validacao/url'

export const metadata: Metadata = { title: r.rotulo }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** "21/11/2026 às 12:30", no fuso de São Paulo. */
function quando(iso: string): string {
  return preencher(r.data_hora, { data: diaMesAno(iso), hora: hora(iso) })
}

const pts = (n: number) => preencher(r.pts, { n })

type Cupom = SaidaCupomDoParticipante

/** A quantidade aprovada do item, só quando o auditor corrigiu para menos. */
function aprovadas(cupom: Cupom, item: Cupom['itens'][number]): string | null {
  if (!cupom.corrigido || item.qtd_aprovada === null || item.qtd_aprovada === item.qtd) return null
  return item.qtd_aprovada === 1 ? r.aprovada : preencher(r.aprovadas, { n: item.qtd_aprovada })
}

/**
 * No recusado: o texto que o aviso já levava, o atendimento (com o protocolo) e, nos antigos, "Enviar nova foto". Sem
 * nada disso, nenhum aviso (a situação já está no cabeçalho).
 */
function Recusado({ cupom, suporte }: { readonly cupom: Cupom; readonly suporte: string | null }) {
  if (cupom.motivo === null && suporte === null && !cupom.pode_reenviar) return null
  return (
    <div className={cx('aviso aviso--erro')} role="status">
      <Icone nome="alerta" />
      <div className={cx('pilha')} style={g('8px')}>
        {cupom.motivo === null ? null : <p>{cupom.motivo}</p>}
        {suporte === null ? null : (
          <p className={cx('peq')}>{preencher(r.recusado_atendimento, { protocolo: cupom.protocolo })}</p>
        )}
        {suporte === null && !cupom.pode_reenviar ? null : (
          <div className={cx('linha')} style={g('8px')}>
            {cupom.pode_reenviar ? (
              <Link className={cx('botao botao--peq')} href={`/app/cupom/reenviar/${cupom.protocolo}`} prefetch={false}>
                {r.reenviar}
              </Link>
            ) : null}
            {suporte === null ? null : (
              <a className={cx('botao botao--contorno botao--peq')} href={suporte} rel="noopener noreferrer">
                <Icone nome="conversa" />
                {r.falar_com_a_baly}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** No devolvido (S-14): o motivo da devolução e "Corrigir cupom" até o fim do cadastro, como na linha do Histórico. */
function Devolvido({
  cupom,
  devolucao,
}: {
  readonly cupom: Cupom
  readonly devolucao: NonNullable<Cupom['devolucao']>
}) {
  return (
    <div className={cx('aviso aviso--alerta')} role="status">
      <Icone nome="alerta" />
      <div className={cx('pilha')} style={g('8px')}>
        <p>{preencher(r.devolvido, { texto: devolucao.texto })}</p>
        {cupom.pode_corrigir && devolucao.ate !== null ? (
          <>
            <p className={cx('peq suave')}>{preencher(r.corrigir_ate, { data: diaMesAno(devolucao.ate) })}</p>
            <div className={cx('linha')} style={g('8px')}>
              <Link className={cx('botao botao--peq')} href={`/app/cupom/corrigir/${cupom.protocolo}`} prefetch={false}>
                {r.corrigir}
              </Link>
            </div>
          </>
        ) : (
          <p className={cx('peq suave')}>{r.prazo_encerrado}</p>
        )}
      </div>
    </div>
  )
}

/**
 * `/app/historico/cupom/[protocolo]` (S-23, 27/11): o cupom do próprio participante, aberto pelo "Ver mais" do aviso de
 * recusa no sino e da linha do cupom recusado no Histórico (acende "Histórico" na navegação). `leituras.cupom` (de
 * outra pessoa ou inexistente, a mesma resposta de não encontrado) ∥ `regras` (o canal de atendimento e o teto por
 * CPF). No visual do colega: a situação, a nota e as datas, os itens e os pontos e a foto enviada, pela URL de 60 s
 * só no `src` de um `<img referrerPolicy="no-referrer">` direto do Storage (sem `next/image`, sem passar pelo
 * servidor). Nada da equipe: no recusado, só o texto que o aviso levava. Outro formato de protocolo → 404.
 */
export default async function CupomDoParticipante({
  params,
}: {
  readonly params: Promise<{ readonly protocolo: string }>
}) {
  await connection()
  const { protocolo } = await params
  if (!REGEX_PROTOCOLO_DO_CUPOM.test(protocolo)) notFound()
  const [resposta, regras] = await Promise.all([lerCupomDoParticipante(protocolo), lerRegras()])

  const titulo = (
    <div>
      <span className={cx('rotulo')}>{r.rotulo}</span>
      <h1>{preencher(r.titulo, { protocolo })}</h1>
    </div>
  )
  const voltar = (
    <div className={cx('acoes')}>
      <Link className={cx('botao botao--contorno')} href="/app/historico">
        {r.voltar}
      </Link>
      <span />
    </div>
  )

  if (!resposta.ok) {
    return (
      <>
        <div className={cx('cabeca')}>{titulo}</div>
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{resposta.mensagem}</div>
        </div>
        {voltar}
      </>
    )
  }

  const c = resposta.dados
  const e = estadoDoCupom(c.status, c.corrigido)
  const aprovado = c.status === 'aprovado'
  const suporte =
    c.status === 'reprovado'
      ? linkDoSuporte(urlDeAtendimento(regras.ok ? regras.dados.suporte_url : null), c.protocolo)
      : null
  // O que o teto por CPF cortou da aprovação (só para explicar "Na cartela").
  const perdidos =
    aprovado && c.pontos_aprovados !== null && c.pontos_creditados !== null
      ? c.pontos_aprovados - c.pontos_creditados
      : 0

  return (
    <>
      <div className={cx('cabeca')}>
        {titulo}
        <span className={cx('status', e.classe)}>{e.rotulo}</span>
      </div>
      {c.status === 'reprovado' ? <Recusado cupom={c} suporte={suporte} /> : null}
      {c.status === 'devolvido' && c.devolucao !== null ? <Devolvido cupom={c} devolucao={c.devolucao} /> : null}
      <div className={cx('colunas')}>
        <div className={cx('pilha')} style={g('20px')}>
          <section className={cx('cartao pilha')} style={g('14px')}>
            <h2>{r.nota}</h2>
            <dl className={cx('dados')}>
              {c.loja === null ? null : (
                <>
                  <dt>{r.loja}</dt>
                  <dd>{c.loja}</dd>
                </>
              )}
              <dt>{r.cnpj}</dt>
              <dd className={cx('mono')}>{c.cnpj}</dd>
              <dt>{r.uf}</dt>
              <dd>{c.uf}</dd>
              <dt>{r.compra}</dt>
              <dd>{c.emissao}</dd>
              <dt>{r.serie_numero}</dt>
              <dd className={cx('mono')}>{preencher(r.serie_numero_valor, { serie: c.serie, numero: c.numero })}</dd>
              <dt>{r.enviado_em}</dt>
              <dd>{quando(c.enviado_em)}</dd>
              {c.devolucao === null ? null : (
                <>
                  <dt>{r.devolvido_em}</dt>
                  <dd>{quando(c.devolucao.devolvido_em)}</dd>
                  {c.devolucao.corrigido_em === null ? null : (
                    <>
                      <dt>{r.corrigido_em}</dt>
                      <dd>{quando(c.devolucao.corrigido_em)}</dd>
                    </>
                  )}
                </>
              )}
              {c.decidido_em === null ? null : (
                <>
                  <dt>{r.analisado_em}</dt>
                  <dd>{quando(c.decidido_em)}</dd>
                </>
              )}
            </dl>
          </section>
          <section className={cx('cartao pilha')} style={g('14px')}>
            <h2>{r.produtos}</h2>
            <div className={cx('lista')}>
              {c.itens.map((item) => {
                const ajuste = aprovadas(c, item)
                return (
                  <div key={item.sku} className={cx('item')}>
                    <span className={cx('item__ico mini')}>{preencher(r.qtd, { n: item.qtd })}</span>
                    <span>
                      {`${item.nome} ${item.embalagem}`}
                      {ajuste === null ? null : <span className={cx('mini suave')}> · {ajuste}</span>}
                    </span>
                    <span className={cx('pts')}>{pts(item.pontos)}</span>
                  </div>
                )
              })}
            </div>
            <dl className={cx('dados')}>
              <dt>{r.pontos_declarados}</dt>
              <dd>{pts(c.pontos_declarados)}</dd>
              {aprovado && c.pontos_aprovados !== null ? (
                <>
                  <dt>{r.pontos_aprovados}</dt>
                  <dd>{pts(c.pontos_aprovados)}</dd>
                </>
              ) : null}
              {aprovado && c.pontos_creditados !== null ? (
                <>
                  <dt>{r.pontos_na_cartela}</dt>
                  <dd>{pts(c.pontos_creditados)}</dd>
                </>
              ) : null}
            </dl>
            {c.correcao_equipe === null ? null : (
              <div className={cx('pilha')} style={g('6px')}>
                <p className={cx('peq')}>
                  {preencher(r.correcao_equipe, {
                    data: quando(c.correcao_equipe.em),
                    antes: c.correcao_equipe.pontos_antes,
                    depois: c.correcao_equipe.pontos_depois,
                  })}
                </p>
                {c.correcao_equipe.itens.length === 0 ? (
                  <p className={cx('mini suave')}>{r.correcao_equipe_estornado}</p>
                ) : (
                  <p className={cx('mini suave')}>
                    {r.correcao_equipe_itens}{' '}
                    {c.correcao_equipe.itens
                      .map((i) => `${preencher(r.qtd, { n: i.qtd })} ${i.nome} ${i.embalagem} (${pts(i.pontos)})`)
                      .join(', ')}
                  </p>
                )}
              </div>
            )}
            {perdidos > 0 && regras.ok ? (
              <p className={cx('mini suave')}>
                {preencher(perdidos === 1 ? r.ponto_perdido : rotulosDoParticipante.pontos_perdidos, {
                  n: perdidos,
                  teto: regras.dados.max_pontos_cpf,
                })}
              </p>
            ) : null}
          </section>
        </div>
        <div className={cx('pilha')} style={g('20px')}>
          <section className={cx('cartao pilha')} style={g('14px')}>
            <h2>{r.foto}</h2>
            {c.foto_url === null ? (
              <div className={cx('foto')}>{r.foto_indisponivel}</div>
            ) : (
              // A moldura da foto do colega (`.foto`, 3:4) na largura do cartão; sem o `overflow` e os mínimos zerados, a
              // foto grande (o tamanho natural) esticava a moldura para fora do cartão.
              <div className={cx('foto')} style={{ width: '100%', overflow: 'hidden' }}>
                <img
                  src={c.foto_url}
                  alt={preencher(r.foto_alt, { protocolo: c.protocolo })}
                  referrerPolicy="no-referrer"
                  style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, objectFit: 'contain' }}
                />
              </div>
            )}
          </section>
        </div>
      </div>
      {voltar}
    </>
  )
}
