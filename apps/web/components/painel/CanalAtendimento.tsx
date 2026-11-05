'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { canalDeAtendimentoValido, CANAL_DE_ATENDIMENTO_MAXIMO } from '@baly/core/leituras/esquemas'
import { definirCanalAtendimento } from '@/lib/acoes/atendimento'
import { mensagem, rotulosDoAtendimento as r } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { Campo } from './Campo.tsx'
import { px } from './colega.ts'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * Canal de atendimento (brindes_especificacao; só o administrador), no cartão do colega: o canal atual, o campo com o
 * link (`https://` ou `mailto:`) e os botões de salvar e remover. A tela pré-valida com a mesma regra do servidor
 * (`canalDeAtendimentoValido`), mas quem decide é o serviço (Zod) e o banco (função e CHECK), com alerta à gestão.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function CanalAtendimento({ atual }: { readonly atual: string | null }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [valor, setValor] = useState(atual ?? '')
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [erroLocal, setErroLocal] = useState<string | null>(null)

  async function gravar(url: string | null) {
    setEnviando(true)
    setFalha(null)
    const resposta = await executar(() => definirCanalAtendimento(url))
    setEnviando(false)
    if (!resposta.ok) {
      setFalha(resposta)
      return
    }
    setValor(resposta.dados.suporte_url ?? '')
    avisar(!resposta.dados.alterado ? r.ok_igual : resposta.dados.suporte_url === null ? r.ok_removido : r.ok_salvo)
    router.refresh()
  }

  function salvar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const limpo = valor.trim()
    if (limpo !== '' && !canalDeAtendimentoValido(limpo)) {
      setErroLocal(mensagem('canal_invalido'))
      return
    }
    setErroLocal(null)
    void gravar(limpo === '' ? null : limpo)
  }

  const erro = erroLocal ?? erroDoCampo(falha, 'url')

  return (
    <section className={px('cartao pilha')} style={g('14px')}>
      <h2>{r.titulo}</h2>
      <dl className={px('dados')}>
        <dt>{r.atual}</dt>
        <dd>{atual ?? r.nenhum}</dd>
      </dl>
      {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <form className={px('pilha')} style={g('14px')} onSubmit={salvar} noValidate>
        <Campo
          id="canal"
          rotulo={r.campo}
          name="url"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={CANAL_DE_ATENDIMENTO_MAXIMO}
          placeholder="https://wa.me/55…"
          value={valor}
          onChange={(e) => {
            setValor(e.target.value)
            setErroLocal(null)
          }}
          dica={r.dica_campo}
          erro={erro}
        />
        <div className={px('linha')} style={g('8px')}>
          <button className={px('botao')} type="submit" disabled={enviando}>
            {r.salvar}
          </button>
          {atual === null ? null : (
            <button
              className={px('botao botao--contorno')}
              type="button"
              disabled={enviando}
              onClick={() => void gravar(null)}
            >
              {r.remover}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}
