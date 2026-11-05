import type { CSSProperties } from 'react'
import Link from 'next/link'
import { cx } from '@/components/app/colega'
import { diaMes, diaMesAno, diaRelativo } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { esperaConfirmacao, etapasDaEntrega, seloDaRecompensa } from '@/lib/cartela/recompensas'

/**
 * A aba "Recompensas" do `app-historico.html` do colega (S-09; regulamento 9.2, 9.3 e 9.9): cada brinde com a faixa,
 * o protocolo, o rastreio como texto (nunca um link montado com ele), o prazo ("entrega até", a data de postagem do
 * sistema) e a linha do tempo de 5 etapas; esperando o endereço, "Confirmar entrega". Cancelado sem o motivo interno.
 * Server Component: nada aqui roda no aparelho.
 */

export interface BrindeNaLista {
  readonly id: number
  readonly protocolo: string
  readonly premio: { readonly nome: string }
  readonly faixa_pontos: number
  readonly em: string
  readonly status: string
  readonly eventos: readonly { readonly status: string; readonly em: string }[]
  readonly rastreio: string | null
  readonly prazo_postagem_ate: string | null
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const ANTES_DA_POSTAGEM = new Set(['disponivel', 'aguardando_endereco', 'solicitado', 'aprovado', 'separado'])

function Brinde({ brinde }: { readonly brinde: BrindeNaLista }) {
  const titulo = `${brinde.premio.nome} · faixa de ${String(brinde.faixa_pontos)} pontos`
  if (esperaConfirmacao(brinde.status)) {
    return (
      <article className={cx('cartao linha entre')} style={g('12px')}>
        <div>
          <b>{titulo}</b>
          <p className={cx('peq suave')}>
            Desbloqueada {diaRelativo(brinde.em) === 'hoje' ? 'hoje' : `em ${diaMes(brinde.em)}`} · falta confirmar o
            endereço
          </p>
        </div>
        <Link className={cx('botao botao--destaque botao--peq')} href="/app/brindes">
          Confirmar entrega
        </Link>
      </article>
    )
  }
  const selo = seloDaRecompensa(brinde.status, true)
  const etapas = etapasDaEntrega(brinde.status, brinde.em, brinde.eventos)
  return (
    <article className={cx('cartao pilha')} style={g('14px')}>
      <div className={cx('linha entre')}>
        <b>{titulo}</b>
        <span className={cx('status', selo.classe)}>{selo.rotulo}</span>
      </div>
      <p className={cx('peq suave')}>
        <span className={cx('mono')}>{brinde.protocolo}</span>
        {brinde.rastreio === null ? null : (
          <>
            {' '}
            · rastreio <span className={cx('mono')}>{brinde.rastreio}</span>
          </>
        )}
        {brinde.prazo_postagem_ate !== null && ANTES_DA_POSTAGEM.has(brinde.status) ? (
          <> · entrega até {diaMesAno(brinde.prazo_postagem_ate)}</>
        ) : null}
      </p>
      <ol className={cx('tempo')}>
        {etapas.map((e) => (
          <li key={e.rotulo} data-feito={e.feita ? '' : undefined}>
            {e.rotulo}
            {e.em === null ? null : <small>{diaMes(e.em)}</small>}
          </li>
        ))}
      </ol>
    </article>
  )
}

export function ListaDeBrindes({ brindes }: { readonly brindes: readonly BrindeNaLista[] }) {
  if (brindes.length === 0) {
    return (
      <div className={cx('cartao vazio')}>
        <Icone nome="presente" />
        <p>Nenhuma recompensa ainda.</p>
        <Link className={cx('botao')} href="/app/brindes">
          Ver recompensas
        </Link>
      </div>
    )
  }
  return (
    <>
      {brindes.map((b) => (
        <Brinde key={b.id} brinde={b} />
      ))}
      <p className={cx('mini suave')}>
        Problema com a entrega (extravio, avaria ou não recebimento)? Fale com o atendimento informando o protocolo.
      </p>
    </>
  )
}
