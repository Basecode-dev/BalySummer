'use client'

import { useCallback, useEffect, useState } from 'react'
import { Icone } from '@/components/app/Icone'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import type { SaidaFicha } from '@baly/core/moderacao/esquemas'
import { ficha } from '@/lib/acoes/moderacao'
import { textosDaModeracao } from '@/lib/mensagens'

/**
 * A ficha do participante do `admin-moderacao-cupom.html` do colega (M16), na janela lateral, carregada **só no
 * clique** (cada abertura vai para a auditoria), com o protocolo do cupom reservado. Nome e CPF mascarados como
 * chegam; o e-mail e o celular do dono do cupom completos, para a equipe falar com a pessoa (10/11), ou "Não
 * cadastrado"; endereço, nunca.
 */
const NAO_CADASTRADO = 'Não cadastrado'

const SITUACAO_DA_CONTA = { ativo: 'status--ok', sinalizado: 'status--erro', bloqueado: 'status--erro' } as const

const SITUACAO_DO_CUPOM = {
  em_analise: ['Em análise', 'status--analise'],
  aprovado: ['Aprovado', 'status--ok'],
  reprovado: ['Recusado', 'status--erro'],
  estornado: ['Estornado', 'status--erro'],
  // S-14: devolvido ao participante para correção.
  devolvido: ['Devolvido para correção', 'status--alerta'],
} as const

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

  const aviso = (
    <p className={px('peq suave')}>
      Disponível só com o cupom reservado por você. Cada abertura fica registrada na auditoria.
    </p>
  )

  if (dados === null) {
    return (
      <>
        {aviso}
        {falha === null ? (
          <p className={px('peq suave')} role="status">
            Carregando…
          </p>
        ) : (
          <Aviso tipo="erro">{falha.mensagem}</Aviso>
        )}
      </>
    )
  }

  const p = dados.participante
  return (
    <>
      {aviso}
      <dl className={px('dados')}>
        <dt>Nome</dt>
        <dd>{p.nome}</dd>
        <dt>CPF</dt>
        <dd className={px('mono')}>{p.cpf}</dd>
        <dt>E-mail</dt>
        <dd>{p.email ?? NAO_CADASTRADO}</dd>
        <dt>Celular</dt>
        <dd className={p.celular === null ? undefined : px('mono')}>{p.celular ?? NAO_CADASTRADO}</dd>
        <dt>Conta</dt>
        <dd>criada há {p.conta_dias} dias</dd>
        <dt>Situação</dt>
        <dd>
          <span className={px('status', SITUACAO_DA_CONTA[p.situacao])}>{textosDaModeracao.situacao[p.situacao]}</span>
        </dd>
        <dt>Aprovados</dt>
        <dd>
          {p.cupons_aprovados} {p.cupons_aprovados === 1 ? 'cupom' : 'cupons'}
        </dd>
      </dl>
      <h3>Cupons</h3>
      <div className={px('rolagem')}>
        <table className={px('tabela')}>
          <thead>
            <tr>
              <th>Protocolo</th>
              <th>Situação</th>
              <th className={px('dir')}>Pts</th>
              <th className={px('dir')}>Risco</th>
            </tr>
          </thead>
          <tbody>
            {dados.cupons.itens.map((c) => {
              const [rotulo, classe] = SITUACAO_DO_CUPOM[c.status]
              return (
                <tr key={c.protocolo}>
                  <td className={px('mono')}>{c.protocolo}</td>
                  <td>
                    <span className={px('status', classe)}>{rotulo}</span>
                  </td>
                  <td className={px('dir')}>{c.pontos}</td>
                  <td className={px('dir')}>{c.risco}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {dados.cupons.proximo_cursor === null ? null : (
        <div>
          <button
            className={px('botao botao--contorno botao--peq')}
            type="button"
            disabled={carregando}
            onClick={() => void carregar(dados.cupons.proximo_cursor)}
          >
            Carregar mais
          </button>
        </div>
      )}
      <h3>Contas ligadas</h3>
      <div className={px('lista')}>
        {dados.contas_ligadas.map((c, i) => (
          <div key={`${c.nome}-${String(i)}`} className={px('item')}>
            <span className={px('item__ico', c.situacao !== 'ativo' && 'item__ico--alerta')}>
              <Icone nome="perfil" />
            </span>
            <div>
              <b>{c.nome}</b>
              <p>
                {textosDaModeracao.ligacao[c.ligacao]} · {c.cupons_aprovados}{' '}
                {c.cupons_aprovados === 1 ? 'cupom aprovado' : 'cupons aprovados'}
              </p>
            </div>
            <span className={px('status', SITUACAO_DA_CONTA[c.situacao])}>
              {textosDaModeracao.situacao[c.situacao]}
            </span>
          </div>
        ))}
      </div>
      {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <p className={px('mini suave')}>
        A ficha nunca mostra nome completo, CPF completo, e-mail, celular nem endereço.
      </p>
    </>
  )
}
