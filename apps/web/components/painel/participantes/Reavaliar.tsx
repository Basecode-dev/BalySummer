'use client'

import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { MOTIVO_MAXIMO, MOTIVO_MINIMO } from '@baly/core/moderacao/esquemas'
import { reavaliar } from '@/lib/acoes/participantes'
import { reavaliacaoEnviavel, textoDaFalhaDaReavaliacao } from '@/lib/equipe/participantes'
import { preencher, rotulosDaPlanilha as R, rotulosDoPainel } from '@/lib/mensagens'
import { calcularCorrecao, correcaoEnviavel } from '@/lib/moderacao/regras'

/**
 * O quadro "Reavaliar" do cupom recusado (S-24), **só para a gestão** e só quando o banco diz que pode (quem decide
 * se aparece é a página, pelo papel da sessão e pelo `pode_reavaliar` do banco; o núcleo e o banco conferem tudo de
 * novo). Aprovar como declarado ou com correção só para menos, item por item; a página oficial "confere" quando o banco
 * a exige (`exigida_na_reavaliacao`); a justificativa de 10 a 200 caracteres (fica fora da auditoria); e a confirmação
 * explícita de que não tem volta. O botão fica desligado até a foto carregar nesta tela (o banco exige a foto vista por
 * quem reavalia). Cada recusa do serviço aparece com o texto dela, no topo do quadro.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface ItemDaReavaliacao {
  readonly sku: string
  readonly nome: string
  readonly embalagem: string
  readonly qtd: number
  readonly pontos_unit: number
}

export interface PropsReavaliar {
  readonly protocolo: string
  readonly itens: readonly ItemDaReavaliacao[]
  readonly pontosDeclarados: number
  /** A página exigida na reavaliação, como o banco diz (obrigatória ou "diverge" registrado): só com o "confere". */
  readonly paginaExigida: boolean
  readonly fotoVista: boolean
  /** Depois de aprovar: a tela relê o cupom. */
  readonly aoReavaliar: () => void
}

export function Reavaliar({
  protocolo,
  itens,
  pontosDeclarados,
  paginaExigida,
  fotoVista,
  aoReavaliar,
}: PropsReavaliar) {
  const avisar = useAvisos()
  const executar = useAcao()
  const [decisao, setDecisao] = useState<'aprovar' | 'corrigir'>('aprovar')
  const [aprovadas, setAprovadas] = useState<Readonly<Record<string, number>>>({})
  const [confere, setConfere] = useState(false)
  const [justificativa, setJustificativa] = useState('')
  const [confirmado, setConfirmado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  const correcao = calcularCorrecao(itens, decisao === 'corrigir' ? aprovadas : {})
  const enviavel = reavaliacaoEnviavel({
    fotoVista,
    decisao,
    correcaoEnviavel: correcaoEnviavel(correcao),
    paginaExigida,
    confere,
    justificativa,
    confirmado,
    enviando,
  })
  const erroJustificativa = erroDoCampo(falha, 'justificativa') === null ? null : R.reavaliar_justificativa_erro
  const falhaGeral =
    falha === null || erroJustificativa !== null ? null : textoDaFalhaDaReavaliacao(falha.erro, falha.mensagem)

  function mudarQuantidade(sku: string, valor: number, maximo: number) {
    setAprovadas((atuais) => ({ ...atuais, [sku]: Math.min(maximo, Math.max(0, valor)) }))
  }

  async function enviar() {
    if (!enviavel) return
    setEnviando(true)
    setFalha(null)
    const r = await executar(() =>
      reavaliar({
        protocolo,
        decisao,
        ...(decisao === 'corrigir' ? { itens: correcao.itens } : {}),
        ...(confere ? { pagina: 'confere' } : {}),
        justificativa,
      }),
    )
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    const { pontos_creditados: n, brindes_concedidos: b } = r.dados
    avisar(preencher(b > 0 ? R.ok_reavaliado_brindes : R.ok_reavaliado, { protocolo, n, b }))
    aoReavaliar()
  }

  return (
    <section className={px('cartao pilha')} style={g('14px')} aria-labelledby="reavaliar-titulo">
      <div className={px('linha entre')}>
        <h2 id="reavaliar-titulo">{R.reavaliar_titulo}</h2>
        <span className={px('status status--info')}>{R.so_gestao}</span>
      </div>
      <p className={px('peq suave')}>{R.reavaliar_dica}</p>
      {falhaGeral === null ? null : (
        <Aviso tipo="erro" role="alert">
          {falhaGeral}
        </Aviso>
      )}
      <form
        className={px('pilha')}
        style={g('14px')}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void enviar()
        }}
      >
        <div className={px('opcoes')} role="radiogroup" aria-label={R.reavaliar_decisao}>
          <label className={px('opcao')}>
            <input
              type="radio"
              name="decisao"
              value="aprovar"
              checked={decisao === 'aprovar'}
              onChange={() => {
                setDecisao('aprovar')
              }}
            />
            <span>
              <b>{R.reavaliar_aprovar}</b>
              <br />
              <span className={px('mini suave')}>{preencher(R.reavaliar_aprovar_dica, { n: pontosDeclarados })}</span>
            </span>
          </label>
          <label className={px('opcao')}>
            <input
              type="radio"
              name="decisao"
              value="corrigir"
              checked={decisao === 'corrigir'}
              onChange={() => {
                setDecisao('corrigir')
                setAprovadas({})
              }}
            />
            <span>
              <b>{R.reavaliar_corrigir}</b>
              <br />
              <span className={px('mini suave')}>{R.reavaliar_corrigir_dica}</span>
            </span>
          </label>
        </div>

        {decisao === 'corrigir' ? (
          <div className={px('pilha')} style={g('8px')}>
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <thead>
                  <tr>
                    <th scope="col">{R.produto}</th>
                    <th scope="col" className={px('dir')}>
                      {R.qtd_aprovada}
                    </th>
                    <th scope="col" className={px('dir')}>
                      {R.pts}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item) => {
                    const valor = aprovadas[item.sku] ?? item.qtd
                    const nome = `${item.nome} ${item.embalagem}`
                    return (
                      <tr key={item.sku}>
                        <td className={px('quebra')}>{nome}</td>
                        <td className={px('dir')}>
                          <span className={px('qtd')} style={{ gridTemplateColumns: '34px 38px 34px' }}>
                            <button
                              type="button"
                              aria-label={preencher(R.menos, { item: nome })}
                              disabled={valor <= 0}
                              onClick={() => {
                                mudarQuantidade(item.sku, valor - 1, item.qtd)
                              }}
                            >
                              −
                            </button>
                            <output aria-label={preencher(R.qtd_de, { item: nome })}>{valor}</output>
                            <button
                              type="button"
                              aria-label={preencher(R.mais, { item: nome })}
                              disabled={valor >= item.qtd}
                              onClick={() => {
                                mudarQuantidade(item.sku, valor + 1, item.qtd)
                              }}
                            >
                              +
                            </button>
                          </span>
                        </td>
                        <td className={px('dir')}>{valor * item.pontos_unit}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className={px('peq')}>
              <b>{preencher(R.reavaliar_total, { n: correcao.total })}</b>
            </p>
            {correcao.diminuiu && correcao.total === 0 ? <p className={px('peq')}>{R.erro_correcao_zera}</p> : null}
          </div>
        ) : null}

        <div className={px('pilha')} style={g('6px')}>
          <label className={px('marcar')}>
            <input
              type="checkbox"
              name="pagina"
              value="confere"
              checked={confere}
              required={paginaExigida}
              aria-describedby={paginaExigida ? 'reavaliar-pagina-dica' : undefined}
              onChange={(e) => {
                setConfere(e.target.checked)
              }}
            />
            <span>
              {R.reavaliar_pagina}{' '}
              {paginaExigida ? (
                <span className={px('status status--alerta')}>{rotulosDoPainel.obrigatoria}</span>
              ) : null}
            </span>
          </label>
          {paginaExigida ? (
            <p className={px('mini suave')} id="reavaliar-pagina-dica">
              {R.reavaliar_pagina_obrigatoria}
            </p>
          ) : null}
        </div>

        <div className={px('campo', erroJustificativa !== null && 'campo--erro')}>
          <label htmlFor="reavaliar-justificativa">{R.reavaliar_justificativa}</label>
          <input
            className={px('entrada')}
            id="reavaliar-justificativa"
            name="justificativa"
            type="text"
            placeholder={R.reavaliar_justificativa_placeholder}
            minLength={MOTIVO_MINIMO}
            maxLength={MOTIVO_MAXIMO}
            required
            autoComplete="off"
            value={justificativa}
            aria-invalid={erroJustificativa === null ? undefined : true}
            aria-describedby="reavaliar-justificativa-dica"
            onChange={(e) => {
              setJustificativa(e.target.value)
            }}
          />
          <small id="reavaliar-justificativa-dica">{R.reavaliar_justificativa_dica}</small>
          {erroJustificativa === null ? null : <p className={px('campo__erro')}>{erroJustificativa}</p>}
        </div>

        <label className={px('marcar')}>
          <input
            type="checkbox"
            name="confirmo"
            checked={confirmado}
            required
            onChange={(e) => {
              setConfirmado(e.target.checked)
            }}
          />
          <span>{R.reavaliar_confirmo}</span>
        </label>

        {fotoVista ? null : <p className={px('peq suave')}>{R.reavaliar_abra_a_foto}</p>}
        <div>
          <button className={px('botao')} type="submit" disabled={!enviavel}>
            {enviando ? R.reavaliar_enviando : R.reavaliar_enviar}
          </button>
        </div>
      </form>
    </section>
  )
}
