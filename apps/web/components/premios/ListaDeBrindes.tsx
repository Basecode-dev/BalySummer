import Link from 'next/link'
import { Icone } from '@/components/app/Icone'
import app from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { formatarData } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './premios.module.css'

/**
 * Brindes concedidos (S-09; regulamento 8.7, 9.2, 9.3 e 9.9): cada brinde com a faixa, o protocolo, o estado, a linha
 * do tempo (as etapas feitas, com data, e as que faltam), o rastreio como texto (nunca um link montado com ele) e o
 * prazo de postagem. Cancelado sem o motivo interno. Server Component: nada aqui roda no aparelho.
 */

export interface EtapaDoBrinde {
  readonly status: string
  readonly rotulo: string
  readonly em?: string
}

export interface BrindeNaLista {
  readonly id: number
  readonly protocolo: string
  /** `imagem_url`: foto pública do brinde (brindes_especificacao), montada pelo servidor. */
  readonly premio: { readonly nome: string; readonly modelo: string; readonly imagem_url?: string | null }
  readonly faixa_pontos: number
  readonly em: string
  readonly status: string
  readonly rotulo: string
  readonly eventos: readonly EtapaDoBrinde[]
  readonly restantes: readonly EtapaDoBrinde[]
  readonly rastreio: string | null
  readonly cancelado: boolean
  readonly prazo_postagem_ate: string | null
}

const ANTES_DA_POSTAGEM = new Set(['aguardando_endereco', 'solicitado', 'aprovado', 'separado'])

function classeDoStatus(status: string): string | undefined {
  if (status === 'entregue') return app.statusOk
  if (status === 'cancelado') return app.statusNeutro
  if (status === 'aguardando_endereco') return app.statusErro
  if (status === 'enviado') return app.statusInfo
  return app.statusAnalise
}

function Brinde({ brinde }: { readonly brinde: BrindeNaLista }) {
  const foto = brinde.premio.imagem_url ?? null
  return (
    <li className={app.cartao}>
      {foto === null ? null : (
        <img
          className={estilos.foto}
          src={foto}
          width={48}
          height={48}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}
      <div className={classes(app.linha, app.entre)}>
        <b>
          {brinde.premio.nome}{' '}
          <span className={app.suave}>· {preencher(r.brinde_faixa, { n: brinde.faixa_pontos })}</span>
        </b>
        <span className={classes(app.status, classeDoStatus(brinde.status))}>{brinde.rotulo}</span>
      </div>
      <p className={classes(app.peq, app.suave)}>
        <span className={app.mono}>{brinde.protocolo}</span> ·{' '}
        {preencher(r.brinde_concedido, { data: formatarData(brinde.em) })}
        {brinde.prazo_postagem_ate !== null && ANTES_DA_POSTAGEM.has(brinde.status) ? (
          <> · {preencher(r.brinde_prazo, { data: formatarData(brinde.prazo_postagem_ate) })}</>
        ) : null}
        {brinde.rastreio === null ? null : (
          <>
            {' '}
            · {r.brinde_rastreio} <span className={app.mono}>{brinde.rastreio}</span>
          </>
        )}
      </p>
      {brinde.status === 'aguardando_endereco' ? (
        <Alerta tipo="atencao">
          {r.aviso_endereco} <Link href="/app/perfil#endereco">{r.aviso_endereco_link}</Link>
        </Alerta>
      ) : null}
      <ol className={estilos.tempo} aria-label={r.brinde_andamento}>
        {brinde.eventos.map((e, i) => (
          <li
            key={`${e.status}-${String(i)}`}
            className={classes(estilos.etapa, estilos.feita, e.status === 'cancelado' && estilos.cancelada)}
          >
            {e.rotulo}
            {e.em === undefined ? null : <small>{formatarData(e.em)}</small>}
          </li>
        ))}
        {brinde.restantes.map((e) => (
          <li key={e.status} className={estilos.etapa}>
            {e.rotulo}
          </li>
        ))}
      </ol>
    </li>
  )
}

export function ListaDeBrindes({ brindes }: { readonly brindes: readonly BrindeNaLista[] }) {
  if (brindes.length === 0) {
    return (
      <div className={classes(app.cartao, app.vazio)}>
        <Icone nome="brinde" />
        <p>{r.brindes_vazio}</p>
      </div>
    )
  }
  return (
    <>
      <ul className={app.pilha}>
        {brindes.map((b) => (
          <Brinde key={b.id} brinde={b} />
        ))}
      </ul>
      <p className={classes(app.mini, app.suave)}>{r.brinde_problema}</p>
    </>
  )
}
