'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { Icone } from '@/components/app/Icone'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { erroDoCampo, useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { SINAIS } from '@baly/core/moderacao/esquemas'
import type { CodigoSinal } from '@baly/core/moderacao/esquemas'
import { abrir, proximo } from '@/lib/acoes/moderacao'
import { enderecoDoCupom } from '@/lib/moderacao/regras'
import type { OrdemDaFila } from '@/lib/moderacao/regras'
import { haQuanto } from '@/lib/equipe/datas'
import { espiar, guardar } from '@/lib/estado'
import { rotulosDosSinais } from '@/lib/mensagens'
import { useAgora } from '@/components/painel/useAgora'

/**
 * A fila do `admin-moderacao.html` do colega (M1 a M3, M13), cega: sem lista de cupons nem nomes. "Pegar próximo
 * cupom" sorteia entre os 10 primeiros, com o filtro opcional por sinal (os chips dele, escolha única: o serviço
 * aceita um sinal); "Abrir por protocolo" exige motivo (10 a 200). Os avisos do mockup (filtro sem cupons, reserva
 * ativa, limite por hora) aparecem no topo. A reserva fica só na memória da página, para o "Abrir C-…".
 */
export interface PropsFilaCega {
  readonly total: number
  readonly porSinal: readonly { readonly sinal: CodigoSinal; readonly quantidade: number }[]
  readonly maisAntigoEm: string | null
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function FilaCega({ total, porSinal, maisAntigoEm }: PropsFilaCega) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const agora = useAgora(60_000)
  const [sinal, setSinal] = useState<CodigoSinal | ''>('')
  const [pegando, setPegando] = useState(false)
  const [abrindo, setAbrindo] = useState(false)
  const [falhaProximo, setFalhaProximo] = useState<FalhaDaAcao | null>(null)
  const [falhaAbrir, setFalhaAbrir] = useState<FalhaDaAcao | null>(null)
  const [reservaAtiva, setReservaAtiva] = useState<{ id: number; protocolo: string } | null>(null)

  function irPara(id: number, protocolo: string, reservadoAte: string, ordem: OrdemDaFila = 'risco') {
    guardar('reserva', { id, protocolo, reservado_ate: reservadoAte })
    router.push(enderecoDoCupom(id, sinal, ordem))
  }

  function lembrarReserva(r: FalhaDaAcao) {
    if (r.erro !== 'reserva_ativa') return
    const guardada = espiar('reserva')
    setReservaAtiva(guardada === null ? null : { id: guardada.id, protocolo: guardada.protocolo })
  }

  /** `maisAntigo` (P-324): "Pegar o mais antigo", no lugar do sorteio entre os 10 primeiros por risco. */
  async function pegarProximo(maisAntigo = false) {
    setPegando(true)
    setFalhaProximo(null)
    const r = await executar(() => proximo(sinal, maisAntigo))
    setPegando(false)
    if (!r.ok) {
      setFalhaProximo(r)
      lembrarReserva(r)
      return
    }
    irPara(r.dados.id, r.dados.protocolo, r.dados.reservado_ate, maisAntigo ? 'antigo' : 'risco')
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

  const quantidades = new Map(porSinal.map((s) => [s.sinal, s.quantidade]))
  const erroMotivo = erroDoCampo(falhaAbrir, 'motivo')
  const erroProtocolo = erroDoCampo(falhaAbrir, 'protocolo')
  const falha = falhaProximo ?? (falhaAbrir !== null && falhaAbrir.campos === undefined ? falhaAbrir : null)

  return (
    <>
      {falha === null ? null : falha.erro === 'fila_vazia' ? (
        <Aviso>{sinal === '' ? falha.mensagem : 'Nenhum cupom com este sinal na fila.'}</Aviso>
      ) : falha.erro === 'reserva_ativa' ? (
        <Aviso tipo="alerta">
          Você já tem um cupom reservado. Decida ou libere antes de pegar outro.
          {reservaAtiva === null ? null : (
            <>
              {' '}
              <Link href={`/admin/moderacao/${String(reservaAtiva.id)}`} prefetch={false}>
                Abrir {reservaAtiva.protocolo}
              </Link>
            </>
          )}
        </Aviso>
      ) : falha.erro === 'teto_decisoes' ? (
        <Aviso tipo="erro">Limite de 300 decisões por hora atingido. Tente de novo mais tarde.</Aviso>
      ) : (
        <Aviso tipo="erro">{falha.mensagem}</Aviso>
      )}

      {total === 0 ? (
        <section className={px('cartao vazio vazio--grande')}>
          <Icone nome="check" />
          <h2>Fila zerada</h2>
          <p>Todos os cupons foram analisados. Bom trabalho!</p>
        </section>
      ) : (
        <section className={px('cartao cartao--grande pilha')} style={g('20px')}>
          <div className={px('linha entre')} style={{ alignItems: 'flex-end' }}>
            <div>
              <p className={px('grande num')}>
                {total} <small>na fila</small>
              </p>
              <p className={px('suave peq')}>
                {maisAntigoEm === null || agora === null ? null : `Mais antigo ${haQuanto(maisAntigoEm, agora)}. `}A
                fila é ordenada por risco e depois pelo mais antigo.
              </p>
            </div>
            <div className={px('linha')} style={{ gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                className={px('botao botao--contorno')}
                type="button"
                disabled={pegando}
                onClick={() => void pegarProximo(true)}
              >
                Pegar o mais antigo
              </button>
              <button
                className={px('botao botao--destaque')}
                type="button"
                disabled={pegando}
                onClick={() => void pegarProximo()}
              >
                Pegar próximo cupom
              </button>
            </div>
          </div>
          <hr />
          <div className={px('pilha')} style={g('10px')}>
            <b>
              Filtrar por sinal <span className={px('suave')}>(opcional)</span>
            </b>
            <p className={px('peq suave')}>
              O próximo cupom é sorteado entre os 10 primeiros da fila filtrada. &quot;Pegar o mais antigo&quot; também
              respeita o filtro.
            </p>
            <div className={px('chips')}>
              {SINAIS.map((s) => (
                <button
                  key={s}
                  className={px('chip')}
                  type="button"
                  aria-pressed={sinal === s}
                  onClick={() => {
                    setFalhaProximo(null)
                    setSinal((atual) => (atual === s ? '' : s))
                  }}
                >
                  {rotulosDosSinais[s]} <b>{quantidades.get(s) ?? 0}</b>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className={px('cartao pilha')} style={g('14px')}>
        <h2>Abrir por protocolo</h2>
        <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void abrirPorProtocolo(e)} noValidate>
          <div className={px('grade')}>
            <div className={px('campo', erroProtocolo !== null && 'campo--erro')}>
              <label htmlFor="protocolo">Protocolo</label>
              <input
                className={px('entrada')}
                id="protocolo"
                name="protocolo"
                type="text"
                placeholder="C-1042"
                autoComplete="off"
                autoCapitalize="characters"
                required
                aria-invalid={erroProtocolo === null ? undefined : true}
              />
              {erroProtocolo === null ? null : <p className={px('campo__erro')}>{erroProtocolo}</p>}
            </div>
            <div className={px('campo', erroMotivo !== null && 'campo--erro')}>
              <label htmlFor="motivo">Motivo</label>
              <input
                className={px('entrada')}
                id="motivo"
                name="motivo"
                type="text"
                placeholder="De 10 a 200 caracteres"
                minLength={10}
                maxLength={200}
                required
                aria-invalid={erroMotivo === null ? undefined : true}
                aria-describedby="motivo-dica"
              />
              <small id="motivo-dica">Não escreva dados pessoais no motivo.</small>
              {erroMotivo === null ? null : <p className={px('campo__erro')}>{erroMotivo}</p>}
            </div>
          </div>
          <div>
            <button className={px('botao botao--contorno')} type="submit" disabled={abrindo}>
              Abrir cupom
            </button>
          </div>
        </form>
      </section>
    </>
  )
}
