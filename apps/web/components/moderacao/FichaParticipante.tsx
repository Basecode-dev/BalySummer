'use client'

import { useCallback, useEffect, useState } from 'react'
import estilos from '@/components/painel/painel.module.css'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Carregando } from '@/components/ui/Carregando'
import type { SaidaFicha } from '@baly/core/moderacao/esquemas'
import { ficha } from '@/lib/acoes/moderacao'
import { dataHora } from '@/lib/equipe/datas'
import { rotulosDoPainel, rotulosDosSinais, rotulosDoStatusDoCupom, textosDaModeracao } from '@/lib/mensagens'

/**
 * Ficha do participante (M16), carregada **só no clique** (cada abertura vai para a auditoria), com o protocolo do
 * cupom reservado. Tudo mascarado como chega: nunca nome completo, CPF, e-mail, celular ou endereço; sem links para os
 * outros cupons (não estão reservados).
 */
export function FichaParticipante({ protocolo }: { readonly protocolo: string }) {
  const executar = useAcao()
  const [dados, setDados] = useState<SaidaFicha | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [carregando, setCarregando] = useState(false)

  const carregar = useCallback(
    async (cursor: string | null) => {
      setCarregando(true)
      setFalha(null)
      const r = await executar(() => ficha(protocolo, cursor ?? ''))
      setCarregando(false)
      if (!r.ok) {
        setFalha(r)
        return
      }
      setDados((anterior) =>
        cursor === null || anterior === null
          ? r.dados
          : { ...r.dados, cupons: { ...r.dados.cupons, itens: [...anterior.cupons.itens, ...r.dados.cupons.itens] } },
      )
    },
    [executar, protocolo],
  )

  useEffect(() => {
    void carregar(null)
  }, [carregar])

  if (dados === null) {
    return falha === null ? <Carregando visivel /> : <Alerta tipo="erro">{falha.mensagem}</Alerta>
  }

  const p = dados.participante
  return (
    <div className={estilos.pilha}>
      <dl className={estilos.dados}>
        <dt>Participante</dt>
        <dd>
          {p.nome} · CPF {p.cpf}
        </dd>
        <dt>Conta</dt>
        <dd>
          criada há {p.conta_dias} dias · {textosDaModeracao.situacao[p.situacao]} · {p.cupons_aprovados} cupons
          aprovados
        </dd>
      </dl>
      <h3>Cupons</h3>
      {dados.cupons.itens.length === 0 ? (
        <p className={estilos.suave}>{rotulosDoPainel.nenhum_cupom}</p>
      ) : (
        <div className={estilos.rolagem}>
          <table className={estilos.tabela}>
            <thead>
              <tr>
                <th scope="col">Protocolo</th>
                <th scope="col">Enviado</th>
                <th scope="col">Status</th>
                <th scope="col" className={estilos.dir}>
                  Pts
                </th>
                <th scope="col" className={estilos.dir}>
                  Risco
                </th>
                <th scope="col">Sinais</th>
              </tr>
            </thead>
            <tbody>
              {dados.cupons.itens.map((c) => (
                <tr key={c.protocolo}>
                  <td>{c.protocolo}</td>
                  <td>{dataHora(c.enviado_em)}</td>
                  <td>{rotulosDoStatusDoCupom[c.status]}</td>
                  <td className={estilos.dir}>{c.pontos}</td>
                  <td className={estilos.dir}>{c.risco}</td>
                  <td className={estilos.quebra}>{c.sinais.map((s) => rotulosDosSinais[s]).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dados.cupons.proximo_cursor === null ? null : (
        <div>
          <Botao
            variante="contorno"
            pequeno
            carregando={carregando}
            onClick={() => void carregar(dados.cupons.proximo_cursor)}
          >
            {rotulosDoPainel.carregar_mais}
          </Botao>
        </div>
      )}
      <h3>Contas ligadas</h3>
      {dados.contas_ligadas.length === 0 ? (
        <p className={estilos.suave}>{rotulosDoPainel.nenhuma_conta_ligada}</p>
      ) : (
        <ul className={estilos.pilha}>
          {dados.contas_ligadas.map((c, i) => (
            <li key={`${c.nome}-${String(i)}`}>
              {c.nome} · {textosDaModeracao.ligacao[c.ligacao]} · {textosDaModeracao.situacao[c.situacao]} ·{' '}
              {c.cupons_aprovados} cupons aprovados
            </li>
          ))}
        </ul>
      )}
      {falha === null ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
    </div>
  )
}
