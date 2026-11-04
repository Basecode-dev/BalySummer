import Link from 'next/link'
import { LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { formatarData } from '@/lib/cupom/formatos'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { Icone } from './Icone.tsx'
import estilos from './app.module.css'

export interface ItemDaAtividade {
  readonly tipo: 'cupom' | 'brinde'
  readonly status: string
  /** Rótulo do status (do core). */
  readonly situacao: string
  /** Loja (sem CPF), CNPJ formatado ou nome do brinde. */
  readonly rotulo: string
  readonly em: string
  readonly pontos: number
}

function pontosComSinal(n: number): string {
  return n > 0 ? `+${String(n)}` : String(n)
}

/** Atividade recente (A7): notas e brindes (sem pontos: não há débito), até 5, ou o convite para a primeira nota. */
export function Atividade({ itens }: { readonly itens: readonly ItemDaAtividade[] }) {
  return (
    <section className={estilos.cartao} aria-labelledby="atividade-titulo">
      <div className={classes(estilos.linha, estilos.entre)}>
        <h2 id="atividade-titulo">{r.atividade}</h2>
        <Link className={estilos.peq} href="/app/historico">
          {r.ver_historico}
        </Link>
      </div>
      {itens.length === 0 ? (
        <div className={estilos.vazio}>
          <Icone nome="nota" />
          <p>{r.atividade_vazia}</p>
          <LinkBotao href="/app/cupom">{r.enviar_nota}</LinkBotao>
        </div>
      ) : (
        <ul className={estilos.lista}>
          {itens.map((a) => {
            const reprovado = a.status === 'reprovado' || a.status === 'estornado' || a.status === 'cancelado'
            const brinde = a.tipo === 'brinde'
            return (
              <li key={`${a.tipo}-${a.em}-${a.rotulo}`} className={estilos.item}>
                <span
                  className={classes(
                    estilos.itemIcone,
                    reprovado && estilos.itemIconeAlerta,
                    brinde && !reprovado && estilos.itemIconeBrinde,
                  )}
                >
                  <Icone nome={brinde ? 'brinde' : reprovado ? 'alerta' : 'nota'} />
                </span>
                <div>
                  <b>{a.situacao}</b>
                  <p>
                    {a.rotulo} · <time dateTime={a.em}>{formatarData(a.em)}</time>
                  </p>
                </div>
                {brinde ? (
                  <span />
                ) : (
                  <span
                    className={classes(estilos.pontos, a.pontos > 0 && a.status === 'aprovado' && estilos.pontosMais)}
                  >
                    {pontosComSinal(a.pontos)}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
