'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { useAvisos } from '@/components/painel/Avisos'
import estilos from '@/components/painel/painel.module.css'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import type { CodigoSinal } from '@baly/core/moderacao/esquemas'
import { MOTIVO_MAXIMO, MOTIVO_MINIMO } from '@baly/core/moderacao/esquemas'
import { abrir, proximo } from '@/lib/acoes/moderacao'
import { espiar, guardar } from '@/lib/estado'
import { rotulosDoPainel, rotulosDosSinais, textosDaModeracao } from '@/lib/mensagens'

/**
 * Fila cega (M1 a M3, M13): sem lista de cupons nem nomes. "Próximo cupom" sorteia entre os 10 primeiros (com filtro
 * opcional por sinal); "Abrir por protocolo" exige motivo (10 a 200), com o aviso de não escrever dado pessoal. A
 * reserva (id, protocolo, prazo) fica só na memória da página, para o "Voltar ao cupom" do `reserva_ativa`.
 */
export interface PropsFilaCega {
  readonly total: number
  readonly porSinal: readonly { readonly sinal: CodigoSinal; readonly quantidade: number }[]
}

export function FilaCega({ total, porSinal }: PropsFilaCega) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [sinal, setSinal] = useState<CodigoSinal | ''>('')
  const [pegando, setPegando] = useState(false)
  const [abrindo, setAbrindo] = useState(false)
  const [falhaProximo, setFalhaProximo] = useState<FalhaDaAcao | null>(null)
  const [falhaAbrir, setFalhaAbrir] = useState<FalhaDaAcao | null>(null)
  const [motivo, setMotivo] = useState('')
  const [reservaAtiva, setReservaAtiva] = useState<{ id: number; protocolo: string } | null>(null)

  function irPara(id: number, protocolo: string, reservadoAte: string) {
    guardar('reserva', { id, protocolo, reservado_ate: reservadoAte })
    router.push(`/admin/moderacao/${String(id)}${sinal === '' ? '' : `?sinal=${sinal}`}`)
  }

  function lembrarReserva(r: FalhaDaAcao) {
    if (r.erro !== 'reserva_ativa') return
    const guardada = espiar('reserva')
    setReservaAtiva(guardada === null ? null : { id: guardada.id, protocolo: guardada.protocolo })
  }

  async function pegarProximo() {
    setPegando(true)
    setFalhaProximo(null)
    const r = await executar(() => proximo(sinal))
    setPegando(false)
    if (!r.ok) {
      setFalhaProximo(r)
      lembrarReserva(r)
      return
    }
    irPara(r.dados.id, r.dados.protocolo, r.dados.reservado_ate)
  }

  async function abrirPorProtocolo(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setAbrindo(true)
    setFalhaAbrir(null)
    const r = await executar(() => abrir(form))
    setAbrindo(false)
    if (!r.ok) {
      setFalhaAbrir(r)
      lembrarReserva(r)
      return
    }
    avisar(`${r.dados.protocolo} reservado para você.`)
    irPara(r.dados.id, r.dados.protocolo, r.dados.reservado_ate)
  }

  const textoFilaVazia =
    falhaProximo?.erro === 'fila_vazia' && sinal !== ''
      ? textosDaModeracao.fila_vazia_com_sinal
      : falhaProximo?.mensagem
  const erroMotivo = erroDoCampo(falhaAbrir, 'motivo')
  const erroProtocolo = erroDoCampo(falhaAbrir, 'protocolo')

  return (
    <div className={estilos.pilha}>
      <section className={estilos.cartao} aria-labelledby="titulo-proximo">
        <h2 id="titulo-proximo">{rotulosDoPainel.proximo_cupom}</h2>
        {porSinal.length > 0 ? (
          <fieldset className={estilos.chips}>
            <legend className="sr-only">{rotulosDoPainel.filtrar_por_sinal}</legend>
            <label className={estilos.chip}>
              <input
                type="radio"
                name="sinal"
                value=""
                checked={sinal === ''}
                onChange={() => {
                  setSinal('')
                }}
              />
              <span>
                {rotulosDoPainel.todos} <b>{total}</b>
              </span>
            </label>
            {porSinal.map((s) => (
              <label key={s.sinal} className={estilos.chip}>
                <input
                  type="radio"
                  name="sinal"
                  value={s.sinal}
                  checked={sinal === s.sinal}
                  onChange={() => {
                    setSinal(s.sinal)
                  }}
                />
                <span>
                  {rotulosDosSinais[s.sinal]} <b>{s.quantidade}</b>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {textoFilaVazia === undefined || falhaProximo === null ? null : (
          <Alerta tipo={falhaProximo.erro === 'fila_vazia' ? 'ok' : 'erro'}>
            {textoFilaVazia}
            {reservaAtiva === null ? null : (
              <>
                {' '}
                <Botao
                  variante="texto"
                  onClick={() => {
                    router.push(`/admin/moderacao/${String(reservaAtiva.id)}`)
                  }}
                >
                  {rotulosDoPainel.voltar_ao_cupom} {reservaAtiva.protocolo}
                </Botao>
              </>
            )}
          </Alerta>
        )}
        <div>
          <Botao carregando={pegando} onClick={() => void pegarProximo()}>
            {rotulosDoPainel.pegar_proximo}
          </Botao>
        </div>
      </section>

      <section className={estilos.cartao} aria-labelledby="titulo-protocolo">
        <h2 id="titulo-protocolo">{rotulosDoPainel.abrir_por_protocolo}</h2>
        <form className={estilos.pilha} onSubmit={(e) => void abrirPorProtocolo(e)} noValidate>
          {falhaAbrir === null || falhaAbrir.campos !== undefined ? null : (
            <Alerta tipo="erro">{falhaAbrir.mensagem}</Alerta>
          )}
          <Campo
            rotulo="Protocolo"
            nome="protocolo"
            autoComplete="off"
            placeholder="C-123"
            autoCapitalize="characters"
            required
            erro={erroProtocolo}
          />
          <div className={estilos.campo}>
            <label htmlFor="campo-motivo">{rotulosDoPainel.motivo_da_abertura}</label>
            <p id="campo-motivo-dica" className={estilos.mini}>
              {textosDaModeracao.aviso_motivo}
            </p>
            <textarea
              id="campo-motivo"
              name="motivo"
              className={estilos.entrada}
              minLength={MOTIVO_MINIMO}
              maxLength={MOTIVO_MAXIMO}
              required
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value)
              }}
              aria-invalid={erroMotivo === null ? undefined : true}
              aria-describedby={erroMotivo === null ? 'campo-motivo-dica' : 'campo-motivo-dica campo-motivo-erro'}
            />
            <span className={estilos.contagem}>
              {motivo.trim().length}/{MOTIVO_MAXIMO}
            </span>
            {erroMotivo === null ? null : (
              <p id="campo-motivo-erro" className={estilos.erroDoCampo}>
                {erroMotivo}
              </p>
            )}
          </div>
          <div>
            <Botao type="submit" variante="contorno" carregando={abrindo}>
              {rotulosDoPainel.abrir_cupom}
            </Botao>
          </div>
        </form>
      </section>
    </div>
  )
}
