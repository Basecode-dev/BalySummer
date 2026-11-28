'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { diaMesAno } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import type { SaidaParticipantesVer } from '@baly/core/moderacao/esquemas'
import { verParticipante } from '@/lib/acoes/participantes'
import { SELO_DO_CUPOM } from '@/lib/equipe/participantes'
import { rotulosDaPlanilha as R, rotulosDoPainel } from '@/lib/mensagens'

/**
 * Os cupons da pessoa na planilha (S-24), do mais novo: protocolo (leva à visualização, sem prefetch: cada abertura vai
 * para a auditoria), situação, enviado, decidido, pontos declarados e aprovados, o motivo interno da recusa (só a
 * equipe) e o selo "Reavaliado". O "Carregar mais" vai pela Server Action, com o cursor só no estado do cliente.
 */
type Cupons = SaidaParticipantesVer['cupons']

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties
const nada = '—'

export function CuponsDaPessoa({ id, inicial }: { readonly id: string; readonly inicial: Cupons }) {
  const executar = useAcao()
  const [itens, setItens] = useState<Cupons['itens']>(inicial.itens)
  const [cursor, setCursor] = useState<string | null>(inicial.proximo_cursor)
  const [carregando, setCarregando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function carregarMais() {
    if (cursor === null) return
    setCarregando(true)
    setFalha(null)
    const r = await executar(() => verParticipante(id, cursor))
    setCarregando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setItens((atuais) => [...atuais, ...r.dados.cupons.itens])
    setCursor(r.dados.cupons.proximo_cursor)
  }

  return (
    <section className={px('pilha')} style={g('12px')}>
      <div className={px('linha entre')}>
        <h2>{R.cupons_titulo}</h2>
      </div>
      <p className={px('peq suave')}>{R.cupons_dica}</p>
      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <caption className={px('sr')}>{R.cupons_legenda}</caption>
            <thead>
              <tr>
                <th scope="col">{R.protocolo}</th>
                <th scope="col">{R.situacao_do_cupom}</th>
                <th scope="col">{R.enviado}</th>
                <th scope="col">{R.decidido}</th>
                <th scope="col" className={px('dir')}>
                  {R.pts_declarados}
                </th>
                <th scope="col" className={px('dir')}>
                  {R.pts_aprovados}
                </th>
                <th scope="col">{R.motivo_interno}</th>
              </tr>
            </thead>
            <tbody>
              {itens.length === 0 ? (
                <tr>
                  <td colSpan={7} className={px('suave')}>
                    {R.nenhum_cupom}
                  </td>
                </tr>
              ) : (
                itens.map((c) => {
                  const selo = SELO_DO_CUPOM[c.status]
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link
                          className={px('mono')}
                          href={`/admin/participantes/cupom/${c.protocolo}`}
                          prefetch={false}
                        >
                          {c.protocolo}
                        </Link>
                      </td>
                      <td>
                        <span className={px('linha')} style={g('6px')}>
                          <span className={px('status', selo.classe)}>{selo.rotulo}</span>
                          {c.reavaliado ? <span className={px('status status--info')}>{R.reavaliado}</span> : null}
                        </span>
                      </td>
                      <td className={px('num')}>{diaMesAno(c.enviado_em)}</td>
                      <td className={px('num')}>{c.decidido_em === null ? nada : diaMesAno(c.decidido_em)}</td>
                      <td className={px('dir num')}>{c.pontos_declarados}</td>
                      <td className={px('dir num')}>{c.pontos_aprovados ?? nada}</td>
                      <td className={px('quebra')}>{c.motivo_interno?.texto ?? nada}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      {cursor === null ? null : (
        <button
          className={px('botao botao--contorno')}
          type="button"
          style={{ justifySelf: 'center' }}
          disabled={carregando}
          onClick={() => void carregarMais()}
        >
          {carregando ? R.carregando : rotulosDoPainel.carregar_mais}
        </button>
      )}
    </section>
  )
}
