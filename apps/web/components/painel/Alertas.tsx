'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { diaMes, diaMesHora, hora } from '@/components/app/datas'
import { marcarAlertaVisto } from '@/lib/acoes/gestao'
import { rotuloDaAcao, rotuloDoPapel } from '@/lib/equipe/auditoria'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { useAcao } from './useAcao'

/**
 * A aba "Alertas" do `admin-auditoria.html` do colega (U2, U3): cada alerta com a ação, quando, quem, o papel e o
 * alvo; "Marcar como visto" (só a gestão; o banco confere que é outra pessoa que não quem gerou) ou "Visto por…".
 */
export interface AlertaDaTela {
  readonly id: number
  readonly em: string
  readonly autor: 'sistema' | { readonly nome: string; readonly papel: string }
  readonly acao: string
  readonly alvo: string | null
  readonly visto: { readonly por: string | null; readonly em: string } | null
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function Alertas({
  itens,
  podeMarcar,
}: {
  readonly itens: readonly AlertaDaTela[]
  readonly podeMarcar: boolean
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [marcando, setMarcando] = useState<number | null>(null)
  const [vistos, setVistos] = useState<Readonly<Record<number, string>>>({})

  async function marcar(id: number) {
    setMarcando(id)
    const r = await executar(() => marcarAlertaVisto(id))
    setMarcando(null)
    if (!r.ok) {
      avisar(r.mensagem, { erro: true })
      return
    }
    setVistos((v) => ({ ...v, [id]: r.dados.visto_em }))
    avisar('Alerta marcado como visto.')
    router.refresh()
  }

  return (
    <>
      <Aviso>
        Cada alerta precisa ser marcado como visto por <b>outra</b> pessoa da gestão, diferente de quem o gerou.
      </Aviso>
      {itens.length === 0 ? <p className={px('peq suave')}>Nenhum alerta.</p> : null}
      {itens.map((a) => {
        const vistoAgora = vistos[a.id]
        return (
          <article key={a.id} className={px('cartao linha entre')} style={g('14px')}>
            <div className={px('pilha')} style={g('4px')}>
              <b>{rotuloDaAcao(a.acao)}</b>
              <span className={px('peq suave')}>
                {diaMesHora(a.em)} ·{' '}
                {a.autor === 'sistema' ? 'Sistema' : `${a.autor.nome} · ${rotuloDoPapel(a.autor.papel)}`} ·{' '}
                {a.alvo ?? '—'}
              </span>
              {a.visto === null ? null : (
                <span className={px('mini')}>
                  <span className={px('status status--neutro')}>
                    Visto{a.visto.por === null ? '' : ` por ${a.visto.por}`} em {diaMes(a.visto.em)} às{' '}
                    {hora(a.visto.em)}
                  </span>
                </span>
              )}
            </div>
            <div className={px('linha')} style={g('8px')}>
              {a.visto !== null ? null : vistoAgora !== undefined ? (
                <span className={px('status status--neutro')}>Visto por você</span>
              ) : podeMarcar ? (
                <button
                  className={px('botao botao--peq')}
                  type="button"
                  disabled={marcando !== null}
                  onClick={() => void marcar(a.id)}
                >
                  Marcar como visto
                </button>
              ) : null}
            </div>
          </article>
        )
      })}
    </>
  )
}
