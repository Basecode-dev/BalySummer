import type { CSSProperties } from 'react'
import Link from 'next/link'
import { tituloDaAtividadeDoBrinde, tituloDaAtividadeDoCupom } from '@/lib/cartela/recompensas'
import { cx } from './colega.ts'
import { diaRelativo } from './datas.ts'
import { Icone } from './Icone.tsx'
import type { NomeDoIcone } from './Icone.tsx'

export interface ItemDaAtividade {
  readonly tipo: 'cupom' | 'brinde'
  readonly status: string
  /** Loja (sem CPF), CNPJ formatado ou nome do brinde. */
  readonly rotulo: string
  readonly em: string
  readonly pontos: number
}

function pontosComSinal(n: number): string {
  return n > 0 ? `+${String(n)}` : String(n)
}

function icone(item: ItemDaAtividade): { readonly nome: NomeDoIcone; readonly classe: string } {
  if (item.tipo === 'brinde') return { nome: 'presente', classe: 'item__ico item__ico--r' }
  if (item.status === 'aprovado') return { nome: 'check', classe: 'item__ico' }
  if (item.status === 'reprovado' || item.status === 'estornado')
    return { nome: 'x', classe: 'item__ico item__ico--alerta' }
  if (item.status === 'devolvido') return { nome: 'alerta', classe: 'item__ico item__ico--alerta' }
  return { nome: 'recibo', classe: 'item__ico' }
}

/**
 * Atividade recente do `app.html` do colega (A7): cupons e recompensas, até 5, ou o convite para o primeiro cupom.
 * Só o dado que a `cartela` traz: "loja ou CNPJ · hoje" e "nome do brinde · hoje" (sem protocolo nem faixa).
 */
export function Atividade({ itens }: { readonly itens: readonly ItemDaAtividade[] }) {
  return (
    <section className={cx('cartao pilha')} style={{ '--g': '4px' } as CSSProperties} aria-labelledby="t-ativ">
      <div className={cx('linha entre')}>
        <h2 id="t-ativ">Atividade recente</h2>
        <Link className={cx('peq')} href="/app/historico">
          Ver histórico
        </Link>
      </div>
      {itens.length === 0 ? (
        <div className={cx('vazio')}>
          <Icone nome="recibo" />
          <p>Cadastre seu primeiro cupom e comece a encher a cartela.</p>
          <Link className={cx('botao')} href="/app/cupom">
            Cadastrar cupom
          </Link>
        </div>
      ) : (
        <div className={cx('lista')}>
          {itens.map((a) => {
            const i = icone(a)
            const titulo =
              a.tipo === 'brinde' ? tituloDaAtividadeDoBrinde(a.status) : tituloDaAtividadeDoCupom(a.status)
            return (
              <div key={`${a.tipo}-${a.em}-${a.rotulo}`} className={cx('item')}>
                <span className={cx(i.classe)}>
                  <Icone nome={i.nome} />
                </span>
                <div>
                  <b>{titulo}</b>
                  <p>
                    {a.rotulo} · <time dateTime={a.em}>{diaRelativo(a.em)}</time>
                  </p>
                </div>
                {a.tipo === 'brinde' ? (
                  <span className={cx('pts')} />
                ) : (
                  <span className={cx('pts', a.status === 'aprovado' && a.pontos > 0 && 'pts--mais')}>
                    {a.status === 'reprovado' || a.status === 'estornado' ? '0' : pontosComSinal(a.pontos)}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
