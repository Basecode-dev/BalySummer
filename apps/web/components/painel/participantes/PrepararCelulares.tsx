'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { prepararCelulares } from '@/lib/acoes/participantes'
import { preencher, rotulosDaPlanilha as R } from '@/lib/mensagens'

/**
 * S-27: o quadro da gestão na planilha para preparar a busca por celular dos já cadastrados (uma vez, depois do
 * `aplicar`). Cada clique roda lotes de 500 no servidor (que decifra e grava o hash; o número nunca chega à tela) até
 * acabar, parar de avançar ou dar erro, e mostra o andamento. Só aparece quando o banco diz que falta alguém.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** Rodadas no máximo por clique (500 por rodada): 100 mil cadastros, com folga. */
const RODADAS = 400

export function PrepararCelulares({ faltam: faltamNoInicio }: { readonly faltam: number }) {
  const router = useRouter()
  const avisar = useAvisos()
  const executar = useAcao()
  const [faltam, setFaltam] = useState(faltamNoInicio)
  const [feitos, setFeitos] = useState(0)
  const [ignorados, setIgnorados] = useState(0)
  const [rodando, setRodando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  /** Um lote, a partir do cursor do anterior. */
  function lote(cursor: string | null) {
    return executar(() => prepararCelulares(cursor))
  }

  async function preparar() {
    setRodando(true)
    setFalha(null)
    let gravados = 0
    let depois: string | null = null
    // Lote a lote, pelo cursor (o que não abriu fica para trás), até o último lote ou até não faltar ninguém.
    for (let rodada = 0; rodada < RODADAS; rodada += 1) {
      const r = await lote(depois)
      if (!r.ok) {
        setFalha(r)
        break
      }
      gravados += r.dados.gravados
      setFeitos((n) => n + r.dados.gravados)
      setIgnorados((n) => n + r.dados.ignorados)
      setFaltam(r.dados.faltam)
      depois = r.dados.proximo
      if (depois === null || r.dados.faltam === 0) break
    }
    setRodando(false)
    if (gravados > 0) avisar(preencher(R.preparar_ok, { n: gravados }))
    router.refresh()
  }

  return (
    <section className={px('cartao pilha')} style={g('10px')} aria-labelledby="preparar-celulares-titulo">
      <div className={px('linha entre')}>
        <h2 id="preparar-celulares-titulo">{R.preparar_titulo}</h2>
        <span className={px('status status--info')}>{R.so_gestao}</span>
      </div>
      <p className={px('peq')} aria-live="polite">
        {rodando ? preencher(R.preparar_andamento, { feitos, faltam }) : preencher(R.preparar_faltam, { n: faltam })}
      </p>
      {ignorados === 0 ? null : <p className={px('peq suave')}>{preencher(R.preparar_ignorados, { n: ignorados })}</p>}
      {falha === null ? null : (
        <Aviso tipo="erro" role="alert">
          {falha.mensagem}
        </Aviso>
      )}
      <div>
        <button
          className={px('botao')}
          type="button"
          disabled={rodando || faltam === 0}
          onClick={() => void preparar()}
        >
          {rodando ? R.preparar_rodando : R.preparar_botao}
        </button>
      </div>
    </section>
  )
}
