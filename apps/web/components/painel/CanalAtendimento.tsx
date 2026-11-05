'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { canalDeAtendimentoValido, CANAL_DE_ATENDIMENTO_MAXIMO } from '@baly/core/leituras/esquemas'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { definirCanalAtendimento } from '@/lib/acoes/atendimento'
import { mensagem, rotulosDoAtendimento as r } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import estilos from './painel.module.css'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * Canal de atendimento (brindes_especificacao; só o administrador): um campo com o link (`https://` ou `mailto:`) e
 * os botões de salvar e remover. A tela pré-valida com a mesma regra do servidor (`canalDeAtendimentoValido`), mas
 * quem decide é o serviço (Zod) e o banco (função e CHECK), com alerta à gestão.
 */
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
    <section className={estilos.cartao} aria-labelledby="titulo-canal">
      <h2 id="titulo-canal">{r.titulo}</h2>
      <p className={estilos.peq}>
        <b>{r.atual}:</b> {atual ?? r.nenhum}
      </p>
      {falha === null || falha.campos !== undefined ? null : <Alerta tipo="erro">{falha.mensagem}</Alerta>}
      <form className={estilos.pilha} onSubmit={salvar} noValidate>
        <Campo
          rotulo={r.campo}
          nome="url"
          tipo="text"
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
        <span className={estilos.linha}>
          <Botao type="submit" carregando={enviando}>
            {r.salvar}
          </Botao>
          {atual === null ? null : (
            <Botao variante="texto" carregando={enviando} onClick={() => void gravar(null)}>
              {r.remover}
            </Botao>
          )}
        </span>
      </form>
    </section>
  )
}
