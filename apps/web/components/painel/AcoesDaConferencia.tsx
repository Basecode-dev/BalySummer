'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { cancelarPedido, confirmarGrupo, devolverGrupo } from '@/lib/acoes/conferencia'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { Folha } from './Folha'
import { erroDoCampo, useAcao } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * As decisões sobre os pedidos de resgate em conferência (auditoria_resgates, 10/11): **Confirmar** (vai para a fila
 * da logística), **Devolver** (com o texto do que o participante precisa corrigir; o brinde volta a aguardar o endereço
 * e o celular, e S-12, regulamento vs3: ele corrige no Perfil e o brinde volta sozinho para a conferência, sem
 * confirmar nada) e **Cancelar** (definitivo, com motivo). S-21 (P-346): confirmar e devolver valem para o grupo (os
 * brindes da pessoa em conferência no mesmo endereço), de uma vez; cancelar é de um brinde, escolhido na janela.
 * S-31 (P-396): com mais de um brinde, quem confere escolhe os que vão agora (todos marcados ao abrir); o desmarcado
 * continua em conferência, com o próprio prazo. Devolver segue valendo para todos: o endereço é o mesmo.
 * Depois de decidir, volta para a fila: o que sobrar da pessoa continua lá.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

type Janela = 'devolver' | 'cancelar' | null

export interface BrindeDaDecisao {
  readonly id: number
  readonly protocolo: string
  /** "01 ioiô BALY · faixa de 30" */
  readonly rotulo: string
}

/** O texto do botão: quantos dos pedidos vão agora para a logística. */
export function rotuloDaConfirmacao(marcados: number, total: number): string {
  if (total === 1) return 'Confirmar e enviar à logística'
  if (marcados === 0) return 'Marque ao menos um pedido'
  if (marcados === total) return `Confirmar os ${String(total)} e enviar à logística`
  return `Confirmar ${String(marcados)} de ${String(total)} e enviar à logística`
}

export function AcoesDaConferencia({ brindes }: { readonly brindes: readonly BrindeDaDecisao[] }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [janela, setJanela] = useState<Janela>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [desmarcados, setDesmarcados] = useState<ReadonlySet<number>>(new Set())
  const erroTexto = erroDoCampo(falha, 'texto')
  const erroMotivo = erroDoCampo(falha, 'motivo')
  const ids = brindes.map((b) => b.id)
  const varios = brindes.length > 1
  const n = String(brindes.length)
  const marcados = brindes.filter((b) => !desmarcados.has(b.id))
  const nomeDoGrupo = varios ? `${n} pedidos` : (brindes[0]?.protocolo ?? 'Pedido')

  function concluir(texto: string) {
    avisar(texto)
    router.replace('/admin/conferencia')
  }

  function marcar(id: number, vai: boolean) {
    setDesmarcados((antes) => {
      const depois = new Set(antes)
      if (vai) depois.delete(id)
      else depois.add(id)
      return depois
    })
  }

  async function confirmar() {
    if (marcados.length === 0) return
    setEnviando(true)
    setFalha(null)
    const r = await executar(() => confirmarGrupo(marcados.map((b) => b.id)))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    const foram =
      marcados.length > 1
        ? `${String(marcados.length)} pedidos confirmados: foram para a logística.`
        : `${marcados[0]?.protocolo ?? 'Pedido'} confirmado: foi para a logística.`
    const ficam = brindes.length - marcados.length
    concluir(
      ficam === 0 ? foram : `${foram} ${ficam === 1 ? '1 continua' : `${String(ficam)} continuam`} em conferência.`,
    )
  }

  async function enviar(evento: SubmitEvent<HTMLFormElement>, qual: 'devolver' | 'cancelar') {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    const alvo = varios ? Number(form.get('brinde')) : (brindes[0]?.id ?? 0)
    setEnviando(true)
    setFalha(null)
    const r =
      qual === 'devolver'
        ? await executar(() => devolverGrupo(ids, form))
        : await executar(() => cancelarPedido(alvo, form))
    setEnviando(false)
    if (!r.ok) {
      setFalha(r)
      return
    }
    setJanela(null)
    if (qual === 'devolver') {
      concluir(varios ? `${nomeDoGrupo} devolvidos ao participante.` : `${nomeDoGrupo} devolvido ao participante.`)
    } else {
      concluir(`${brindes.find((b) => b.id === alvo)?.protocolo ?? 'Pedido'} cancelado.`)
    }
  }

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>Decisão</h2>
      <p className={px('peq suave')}>
        {varios
          ? 'Confira o nome, o endereço, o celular e os pontos. Está tudo certo? Confirme e os pedidos marcados vão juntos para a logística. O que você desmarcar continua em conferência, com o próprio prazo.'
          : 'Confira o nome, o endereço, o celular e os pontos. Está tudo certo? Confirme e o pedido vai para a logística.'}
      </p>
      {varios ? (
        <div className={px('lista')} role="group" aria-label="Pedidos que vão agora para a logística">
          {brindes.map((b) => (
            <label key={b.id} className={px('item')}>
              <span className={px('marcar')}>
                <input
                  type="checkbox"
                  checked={!desmarcados.has(b.id)}
                  disabled={enviando}
                  onChange={(e) => {
                    marcar(b.id, e.target.checked)
                  }}
                />
              </span>
              <span>
                <b>{b.rotulo}</b>
                <br />
                <span className={px('mini suave mono')}>{b.protocolo}</span>
              </span>
            </label>
          ))}
        </div>
      ) : null}
      {falha === null || janela !== null ? null : <Aviso tipo="erro">{falha.mensagem}</Aviso>}
      <div className={px('linha')} style={g('8px')}>
        <button
          className={px('botao')}
          type="button"
          disabled={enviando || marcados.length === 0}
          onClick={() => void confirmar()}
        >
          {rotuloDaConfirmacao(marcados.length, brindes.length)}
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
          {varios ? `Devolver os ${n} para correção` : 'Devolver para correção'}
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
          {varios ? 'Cancelar um pedido' : 'Cancelar pedido'}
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
          {varios ? (
            <p className={px('peq')}>
              Os {n} brindes voltam para o participante, que corrige o endereço ou o celular no Perfil; ao salvar, eles
              voltam sozinhos para a conferência, e o prazo de 30 dias recomeça. Ele vê este texto no aviso e no cartão
              de cada brinde.
            </p>
          ) : (
            <p className={px('peq')}>
              O brinde volta para o participante, que corrige o endereço ou o celular no Perfil; ao salvar, o brinde
              volta sozinho para a conferência, e o prazo de 30 dias recomeça. Ele vê este texto no aviso e no cartão do
              brinde.
            </p>
          )}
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
        titulo={varios ? 'Cancelar um pedido' : 'Cancelar pedido'}
        aoFechar={() => {
          setJanela(null)
        }}
      >
        <form className={px('pilha')} style={g('12px')} noValidate onSubmit={(e) => void enviar(e, 'cancelar')}>
          <p className={px('peq')}>O cancelamento é definitivo e a gestão recebe um alerta.</p>
          {varios ? (
            <div className={px('campo')}>
              <label htmlFor="conf-brinde">Qual pedido</label>
              <select className={px('entrada')} id="conf-brinde" name="brinde" required defaultValue={String(ids[0])}>
                {brindes.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.protocolo} · {b.rotulo}
                  </option>
                ))}
              </select>
              <p className={px('mini suave')}>Os outros continuam em conferência.</p>
            </div>
          ) : null}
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
