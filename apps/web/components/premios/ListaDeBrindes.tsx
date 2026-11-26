import type { CSSProperties } from 'react'
import Link from 'next/link'
import { cx } from '@/components/app/colega'
import { diaMes, diaMesAno, diaRelativo } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { aguardaEnderecoECelular, etapasDaEntrega, pedeCorrecao, seloDaRecompensa } from '@/lib/cartela/recompensas'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

/**
 * A aba "Recompensas" do `app-historico.html` do colega (S-09; regulamento 9.2, 9.3 e 9.9): cada brinde com a faixa,
 * o protocolo, o rastreio como texto (nunca um link montado com ele; S-16: o link vem pronto da logística, só
 * `https://`, conferido no banco e no núcleo, e abre em outra aba com o domínio ao lado), o prazo ("entrega até", a data de postagem do
 * sistema) e a linha do tempo de 5 etapas. S-12 (regulamento vs3): aguardando o endereço e o celular, o atalho
 * "Completar o perfil" (sem confirmação); não entregue depois das 3 tentativas (9.11), o desfecho na última etapa e o
 * aviso de que não há reenvio. O devolvido pelo auditor: "Correção pedida", o texto do que corrigir e "Corrigir no
 * Perfil". O prazo é o da postagem (9.2; a entrega depende dos Correios, 9.4). Cancelado sem o motivo interno. Server
 * Component: nada aqui roda no aparelho.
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
  /** S-16: o link da página de rastreio da transportadora (nulo sem link). */
  readonly rastreio_url?: string | null
  readonly prazo_postagem_ate: string | null
  /** O que o auditor pediu para corrigir (só no brinde devolvido; o histórico não traz, vem da cartela). */
  readonly correcao?: string | null
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

const ANTES_DA_POSTAGEM = new Set(['disponivel', 'aguardando_endereco', 'solicitado', 'aprovado', 'separado'])

function Brinde({ brinde }: { readonly brinde: BrindeNaLista }) {
  const titulo = `${brinde.premio.nome} · faixa de ${String(brinde.faixa_pontos)} pontos`
  const correcao = brinde.correcao ?? null
  if (pedeCorrecao(brinde.status, correcao)) {
    const selo = seloDaRecompensa(brinde.status, true, correcao)
    return (
      <article className={cx('cartao pilha')} style={g('12px')}>
        <div className={cx('linha entre')}>
          <b>{titulo}</b>
          <span className={cx('status', selo.classe)}>{selo.rotulo}</span>
        </div>
        <div className={cx('aviso aviso--alerta')} role="status">
          <Icone nome="alerta" />
          <div>
            <b>{r.brinde_correcao_titulo}</b> {correcao}
          </div>
        </div>
        <div className={cx('linha entre')} style={g('12px')}>
          <p className={cx('peq')}>{r.brinde_correcao_dica}</p>
          <Link className={cx('botao botao--destaque botao--peq')} href="/app/perfil">
            {r.brinde_corrigir_perfil}
          </Link>
        </div>
      </article>
    )
  }
  if (aguardaEnderecoECelular(brinde.status)) {
    return (
      <article className={cx('cartao linha entre')} style={g('12px')}>
        <div>
          <b>{titulo}</b>
          <p className={cx('peq suave')}>
            Desbloqueada {diaRelativo(brinde.em) === 'hoje' ? 'hoje' : `em ${diaMes(brinde.em)}`} · aguardando endereço
            e celular
          </p>
        </div>
        <Link className={cx('botao botao--destaque botao--peq')} href="/app/perfil">
          {r.brinde_completar_perfil}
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
        {brinde.rastreio_url === undefined || brinde.rastreio_url === null ? null : (
          <>
            {' '}
            ·{' '}
            <a href={brinde.rastreio_url} target="_blank" rel="noopener noreferrer">
              Acompanhar entrega
            </a>{' '}
            ({new URL(brinde.rastreio_url).hostname})
          </>
        )}
        {brinde.prazo_postagem_ate !== null && ANTES_DA_POSTAGEM.has(brinde.status) ? (
          <> · postagem até {diaMesAno(brinde.prazo_postagem_ate)}</>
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
      {brinde.status === 'nao_entregue' ? <p className={cx('peq suave')}>{r.brinde_nao_entregue_dica}</p> : null}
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
