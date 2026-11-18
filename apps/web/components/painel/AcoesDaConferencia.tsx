'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { cancelarPedido, confirmarPedido, devolverPedido } from '@/lib/acoes/conferencia'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * As decisões do auditor sobre um pedido de resgate (auditoria_resgates, 10/11): **Confirmar** (vai para a fila da
 * logística), **Devolver** (com o texto do que o participante precisa corrigir; o brinde volta a aguardar o endereço e
 * o celular, e S-12, regulamento vs3: ele corrige no Perfil e o brinde volta sozinho para a conferência, sem confirmar
 * nada) e **Cancelar** (definitivo, com motivo). Depois de decidir, volta para a fila: o pedido deixa de estar em
 * conferência.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

type Janela = 'devolver' | 'cancelar' | null

export function AcoesDaConferencia({ id, protocolo }: { readonly id: number; readonly protocolo: string }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const erroTexto = erroDoCampo(falha, 'texto')
  const erroMotivo = erroDoCampo(falha, 'motivo')

  function concluir(texto: string) {
    avisar(texto)
    router.replace('/admin/conferencia')
  }

  async function confirmar() {
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => confirmarPedido(id))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    concluir(`${protocolo} confirmado: foi para a logística.`)
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>, qual: 'devolver' | 'cancelar') {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r =
      qual === 'devolver'
        ? await executar(() => devolverPedido(id, form))
        : await executar(() => cancelarPedido(id, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setJanela(null)
    concluir(qual === 'devolver' ? `${protocolo} devolvido ao participante.` : `${protocolo} cancelado.`)
  }

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>Decisão</h2>
      <p className={px('peq suave')}>
        Confira o nome, o endereço, o celular e os pontos. Está tudo certo? Confirme e o pedido vai para a logística.
      </p>
      {falha === null || janela !== null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <div className={px('linha')} style={g('8px')}>
        <button className={px('botao')} type="button" disabled={enviando} onClick={() => void confirmar()}>
          Confirmar e enviar à logística
        </button>
        <button
          className={px('botao botao--contorno')}
          type="button"
          disabled={enviando}
          onClick={() => {
            setFalha(null)
            setJanela('devolver')
          }}
        >
          Devolver para correção
        </button>
        <button
          className={px('botao botao--contorno')}
          type="button"
          disabled={enviando}
          onClick={() => {
            setFalha(null)
            setJanela('cancelar')
          }}
        >
          Cancelar pedido
        </button>
      </div>

      <Folha
        aberta={janela === 'devolver'}
        titulo="Devolver para correção"
        aoFechar={() => {
          setJanela(null)
        }}
      >
        <form className={px('pilha')} style={g('12px')} noValidate onSubmit={(e) => void enviar(e, 'devolver')}>
          <p className={px('peq')}>
            O brinde volta para o participante, que corrige o endereço ou o celular no Perfil; ao salvar, o brinde volta
            sozinho para a conferência, e o prazo de 30 dias recomeça. Ele vê este texto no aviso e no cartão do brinde.
          </p>
          <div className={px('campo', erroTexto !== null && 'campo--erro')}>
            <label htmlFor="conf-texto">O que o participante precisa corrigir</label>
            <textarea
              className={px('entrada')}
              id="conf-texto"
              name="texto"
              rows={4}
              maxLength={400}
              required
              placeholder="Ex.: o CEP não bate com a cidade. Corrija o endereço no Perfil."
            />
            <p className={px('mini suave')}>De 10 a 400 caracteres. Não escreva dados pessoais.</p>
            {erroTexto === null ? null : <p className={px('campo__erro')}>{erroTexto}</p>}
          </div>
          {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
          <button className={px('botao')} type="submit" disabled={enviando}>
            Devolver ao participante
          </button>
        </form>
      </Folha>

      <Folha
        aberta={janela === 'cancelar'}
        titulo="Cancelar pedido"
        aoFechar={() => {
          setJanela(null)
        }}
      >
        <form className={px('pilha')} style={g('12px')} noValidate onSubmit={(e) => void enviar(e, 'cancelar')}>
          <p className={px('peq')}>O cancelamento é definitivo e a gestão recebe um alerta.</p>
          <div className={px('campo', erroMotivo !== null && 'campo--erro')}>
            <label htmlFor="conf-motivo">Motivo</label>
            <textarea className={px('entrada')} id="conf-motivo" name="motivo" rows={3} maxLength={200} required />
            <p className={px('mini suave')}>De 10 a 200 caracteres.</p>
            {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
          </div>
          {falha === null || falha.campos !== undefined ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
          <button className={px('botao botao--bloco')} type="submit" disabled={enviando}>
            Cancelar pedido
          </button>
        </form>
      </Folha>
    </section>
  )
}
