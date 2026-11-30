'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { diaMesAno } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { BUSCA_MAXIMA, BUSCA_MINIMA } from '@baly/core/moderacao/esquemas'
import type { SaidaParticipantesListar } from '@baly/core/moderacao/esquemas'
import { listarParticipantes } from '@/lib/acoes/participantes'
import { argumentosDoCarregarMais, pareceCelular, SELO_DA_CONTA, termoDaBusca } from '@/lib/equipe/participantes'
import { preencher, rotulosDaPlanilha as R, rotulosDoPainel, textosDaModeracao } from '@/lib/mensagens'

/**
 * A planilha de participantes (S-24), no visual das tabelas do painel do colega: nome, CPF mascarado (como chega do
 * núcleo), UF, cadastro, número de cupons e a situação da conta, 50 por vez em ordem alfabética. A primeira página vem
 * do servidor; a busca e o "Carregar mais" vão pela Server Action, com o termo e o cursor **só no estado do cliente**:
 * nunca na URL (o formulário é POST e o campo não tem `name`), no histórico do navegador ou em cache compartilhado.
 * Abrir a pessoa vai para a auditoria: o link não faz prefetch.
 */
type Pessoa = SaidaParticipantesListar['itens'][number]

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface PropsBuscaDaPlanilha {
  readonly valor: string
  /** O termo da lista que está na tela (`null` = todos). */
  readonly aplicada: string | null
  readonly erro: string | null
  readonly ocupada: boolean
  readonly aoMudar: (valor: string) => void
  readonly aoBuscar: () => void
  readonly aoLimpar: () => void
}

/** O quadro da busca pelo nome. */
export function BuscaDaPlanilha({ valor, aplicada, erro, ocupada, aoMudar, aoBuscar, aoLimpar }: PropsBuscaDaPlanilha) {
  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <form
        className={px('pilha')}
        style={g('12px')}
        method="post"
        role="search"
        aria-label={R.busca_rotulo}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          aoBuscar()
        }}
      >
        <div className={px('campo', erro !== null && 'campo--erro')}>
          <label htmlFor="planilha-busca">{R.busca_rotulo}</label>
          <input
            className={px('entrada')}
            id="planilha-busca"
            type="search"
            value={valor}
            minLength={BUSCA_MINIMA}
            maxLength={BUSCA_MAXIMA}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={erro === null ? undefined : true}
            aria-describedby="planilha-busca-dica"
            onChange={(e) => {
              aoMudar(e.target.value)
            }}
          />
          <small id="planilha-busca-dica">{R.busca_dica}</small>
          {erro === null ? null : <p className={px('campo__erro')}>{erro}</p>}
        </div>
        <div className={px('linha')} style={g('8px')}>
          <button className={px('botao')} type="submit" disabled={ocupada}>
            {ocupada ? R.buscando : R.buscar}
          </button>
          {aplicada === null ? null : (
            <button className={px('botao botao--texto')} type="button" disabled={ocupada} onClick={aoLimpar}>
              {R.limpar_busca}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

/** A tabela da planilha (o nome leva à pessoa). */
export function TabelaDaPlanilha({
  itens,
  buscando,
  porCelular = false,
}: {
  readonly itens: readonly Pessoa[]
  readonly buscando: boolean
  /** S-27: a busca foi pelo celular (a mensagem de "ninguém" muda). */
  readonly porCelular?: boolean
}) {
  return (
    <div className={px('cartao tabela-cartao')}>
      <div className={px('rolagem')}>
        <table className={px('tabela')}>
          <caption className={px('sr')}>{R.legenda}</caption>
          <thead>
            <tr>
              <th scope="col">{R.nome}</th>
              <th scope="col">{R.cpf}</th>
              <th scope="col">{R.uf}</th>
              <th scope="col">{R.cadastro}</th>
              <th scope="col" className={px('dir')}>
                {R.cupons}
              </th>
              <th scope="col">{R.situacao}</th>
            </tr>
          </thead>
          <tbody>
            {itens.length === 0 ? (
              <tr>
                <td colSpan={6} className={px('suave')}>
                  {porCelular ? R.nenhum_com_celular : buscando ? R.nenhum_na_busca : R.nenhum}
                </td>
              </tr>
            ) : (
              itens.map((p) => (
                <tr key={p.id}>
                  <td className={px('quebra')}>
                    <Link href={`/admin/participantes/${p.id}`} prefetch={false}>
                      {p.nome === '' ? R.sem_nome : p.nome}
                    </Link>
                  </td>
                  <td className={px('mono')}>{p.cpf}</td>
                  <td>{p.uf ?? R.sem_uf}</td>
                  <td className={px('num')}>{diaMesAno(p.cadastro_em)}</td>
                  <td className={px('dir num')}>{p.cupons}</td>
                  <td>
                    <span className={px('status', SELO_DA_CONTA[p.situacao])}>
                      {textosDaModeracao.situacao[p.situacao]}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export interface PropsPlanilha {
  /** A primeira página, sem busca (do servidor). */
  readonly inicial: SaidaParticipantesListar
  /** O que fica ao lado da busca (o atalho do protocolo). */
  readonly children?: ReactNode
}

export function Planilha({ inicial, children }: PropsPlanilha) {
  const executar = useAcao()
  const [valor, setValor] = useState('')
  const [aplicada, setAplicada] = useState<string | null>(null)
  const [itens, setItens] = useState<readonly Pessoa[]>(inicial.itens)
  const [cursor, setCursor] = useState<string | null>(inicial.proximo_cursor)
  const [ocupada, setOcupada] = useState<'busca' | 'mais' | null>(null)
  const [erroDaBusca, setErroDaBusca] = useState<string | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function buscar() {
    const lido = termoDaBusca(valor)
    if (!lido.ok) {
      setErroDaBusca(R.busca_curta)
      return
    }
    setErroDaBusca(null)
    setFalha(null)
    if (lido.termo === null) {
      limpar()
      return
    }
    setOcupada('busca')
    const r = await executar(() => listarParticipantes(lido.termo, ''))
    setOcupada(null)
    if (!r.ok) {
      const campo = erroDoCampo(r, 'busca')
      if (campo === null) setFalha(r)
      else setErroDaBusca(campo === 'celular_invalido' ? R.busca_celular_invalida : R.busca_curta)
      return
    }
    setItens(r.dados.itens)
    setCursor(r.dados.proximo_cursor)
    setAplicada(lido.termo)
  }

  function limpar() {
    setValor('')
    setAplicada(null)
    setErroDaBusca(null)
    setFalha(null)
    setItens(inicial.itens)
    setCursor(inicial.proximo_cursor)
  }

  async function carregarMais() {
    const argumentos = argumentosDoCarregarMais({ aplicada, valor, cursor })
    if (argumentos === null) return
    setOcupada('mais')
    setFalha(null)
    const r = await executar(() => listarParticipantes(...argumentos))
    setOcupada(null)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setItens((atuais) => [...atuais, ...r.dados.itens])
    setCursor(r.dados.proximo_cursor)
  }

  return (
    <>
      <div className={px('colunas')}>
        <BuscaDaPlanilha
          valor={valor}
          aplicada={aplicada}
          erro={erroDaBusca}
          ocupada={ocupada !== null}
          aoMudar={setValor}
          aoBuscar={() => void buscar()}
          aoLimpar={limpar}
        />
        {children}
      </div>
      {aplicada === null ? null : (
        <p className={px('peq suave')} role="status">
          {pareceCelular(aplicada)
            ? R.resultado_da_busca_celular
            : preencher(R.resultado_da_busca, { termo: aplicada })}
        </p>
      )}
      {falha === null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <TabelaDaPlanilha
        itens={itens}
        buscando={aplicada !== null}
        porCelular={aplicada !== null && pareceCelular(aplicada)}
      />
      {cursor === null ? null : (
        <button
          className={px('botao botao--contorno')}
          type="button"
          style={{ justifySelf: 'center' }}
          disabled={ocupada !== null}
          onClick={() => void carregarMais()}
        >
          {ocupada === 'mais' ? R.carregando : rotulosDoPainel.carregar_mais}
        </button>
      )}
    </>
  )
}
