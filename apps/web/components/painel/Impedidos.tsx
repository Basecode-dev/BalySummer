'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Icone } from '@/components/app/Icone'
import type { SaidaImpedidosListar } from '@baly/core/admin'
import { adicionarImpedido, removerImpedido } from '@/lib/acoes/impedidos'
import { diaMesHora } from '@/components/app/datas'
import { preencher, rotulosDosImpedidos as r, textosDaModeracao } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * CPFs impedidos (S-09, decisão 4; só o administrador), no mesmo desenho das telas de gestão do colega
 * (`admin-usuarios.html`: o botão no cabeçalho, a tabela no cartão e as janelas). O CPF digitado fica só no formulário
 * e é limpo depois do envio; a lista mostra só o mascarado que o servidor devolve. Já existindo conta com o CPF, a tela
 * avisa (o cadastro não é apagado). Remover pede confirmação.
 */
type Item = SaidaImpedidosListar['itens'][number]

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function Impedidos({
  itens,
  proximos,
}: {
  readonly itens: SaidaImpedidosListar['itens']
  readonly proximos: string | null
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [adicionando, setAdicionando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [jaCadastrado, setJaCadastrado] = useState(false)
  const [remover, setRemover] = useState<Item | null>(null)
  const [falhaRemover, setFalhaRemover] = useState<FalhaDaAcao | null>(null)

  async function adicionar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const formulario = evento.currentTarget
    const form = new FormData(formulario)
    setEnviando(true)
    setFalha(null)
    setJaCadastrado(false)
    const resposta = await executar(() => adicionarImpedido(form))
    setEnviando(false)
    if (!resposta.ok) {
      setFalha(resposta)
      return
    }
    // O CPF completo sai do formulário assim que o servidor responde.
    formulario.reset()
    setJaCadastrado(resposta.dados.ja_cadastrado)
    setAdicionando(false)
    avisar(r.ok_adicionado)
    router.refresh()
  }

  async function confirmarRemocao() {
    if (remover === null) return
    setEnviando(true)
    setFalhaRemover(null)
    const id = remover.id
    const resposta = await executar(() => removerImpedido(id))
    setEnviando(false)
    if (!resposta.ok) {
      setFalhaRemover(resposta)
      if (resposta.erro === 'impedido_nao_encontrado') router.refresh()
      return
    }
    setRemover(null)
    avisar(r.ok_removido)
    router.refresh()
  }

  const erroMotivo = erroDoCampo(falha, 'motivo')

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>{r.rotulo}</span>
          <h1>{r.titulo}</h1>
        </div>
        <div className={px('linha')}>
          <button
            className={px('botao botao--peq')}
            type="button"
            onClick={() => {
              setFalha(null)
              setAdicionando(true)
            }}
          >
            <Icone nome="mais" />
            {r.adicionar}
          </button>
        </div>
      </div>
      {jaCadastrado ? <Aviso tipo="alerta">{r.ok_ja_cadastrado}</Aviso> : null}
      <div className={px('cartao tabela-cartao')}>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <thead>
              <tr>
                <th>{r.cpf}</th>
                <th>{r.motivo_coluna}</th>
                <th>{r.criado_em}</th>
                <th>{r.criado_por}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {itens.length === 0 ? (
                <tr>
                  <td colSpan={5} className={px('suave')}>
                    {r.vazio}
                  </td>
                </tr>
              ) : (
                itens.map((item) => (
                  <tr key={item.id}>
                    <td className={px('mono')}>{item.cpf}</td>
                    <td className={px('quebra')}>{item.motivo ?? r.origens[item.origem]}</td>
                    <td className={px('peq suave')}>{diaMesHora(item.criado_em)}</td>
                    <td>{item.criado_por ?? r.sem_autor}</td>
                    <td className={px('dir')}>
                      <button
                        className={px('botao botao--contorno botao--peq')}
                        type="button"
                        onClick={() => {
                          setFalhaRemover(null)
                          setRemover(item)
                        }}
                      >
                        {r.remover}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {proximos === null ? null : (
        <Link className={px('botao botao--contorno')} href={proximos} style={{ justifySelf: 'center' }}>
          Carregar mais
        </Link>
      )}
      <p className={px('mini suave')}>{r.explicacao}</p>

      <Folha
        aberta={adicionando}
        titulo={r.adicionar}
        aoFechar={() => {
          setAdicionando(false)
        }}
      >
        <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void adicionar(e)} noValidate>
          {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
          <Campo
            id="ic"
            rotulo={r.cpf}
            name="cpf"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            placeholder="000.000.000-00"
            required
            erro={erroDoCampo(falha, 'cpf')}
          />
          <div className={px('campo', erroMotivo !== null && 'campo--erro')}>
            <label htmlFor="im">Motivo</label>
            <textarea
              className={px('entrada')}
              id="im"
              name="motivo"
              placeholder="De 10 a 200 caracteres"
              minLength={10}
              maxLength={200}
              required
              aria-invalid={erroMotivo === null ? undefined : true}
            />
            <small>{textosDaModeracao.aviso_motivo}</small>
            {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
          </div>
          <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
            {r.adicionar}
          </button>
        </form>
      </Folha>

      <Folha
        aberta={remover !== null}
        titulo={r.remover}
        aoFechar={() => {
          setRemover(null)
        }}
      >
        {remover === null ? null : (
          <>
            <p>{preencher(r.confirmar_remover, { cpf: remover.cpf })}</p>
            {falhaRemover === null ? null : <Aviso tipo="erro">{falhaRemover.mensagem}</Aviso>}
            <div className={px('acoes')}>
              <button
                className={px('botao botao--contorno')}
                type="button"
                onClick={() => {
                  setRemover(null)
                }}
              >
                Cancelar
              </button>
              <button className={px('botao')} type="button" disabled={enviando} onClick={() => void confirmarRemocao()}>
                {r.remover}
              </button>
            </div>
          </>
        )}
      </Folha>
    </>
  )
}
