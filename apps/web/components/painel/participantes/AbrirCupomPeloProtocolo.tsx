'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { px } from '@/components/painel/colega'
import { rotaDoCupom } from '@/lib/equipe/participantes'
import { rotulosDaPlanilha as R } from '@/lib/mensagens'

/**
 * O atalho da planilha (S-24): o protocolo do cupom (C-123) abre a visualização do cupom em qualquer situação, sem
 * reservar. O protocolo vai na URL (não é dado pessoal); quem confere se ele existe e se a pessoa pode vê-lo é o serviço.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function AbrirCupomPeloProtocolo() {
  const router = useRouter()
  const [erro, setErro] = useState<string | null>(null)

  return (
    <section className={px('cartao pilha')} style={g('12px')}>
      <h2>{R.atalho_titulo}</h2>
      <form
        className={px('pilha')}
        style={g('12px')}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          const valor = new FormData(e.currentTarget).get('protocolo')
          const rota = rotaDoCupom(typeof valor === 'string' ? valor : '')
          if (rota === null) {
            setErro(R.atalho_invalido)
            return
          }
          setErro(null)
          router.push(rota)
        }}
      >
        <div className={px('campo', erro !== null && 'campo--erro')}>
          <label htmlFor="planilha-protocolo">{R.atalho_campo}</label>
          <input
            className={px('entrada')}
            id="planilha-protocolo"
            name="protocolo"
            type="text"
            placeholder="C-1042"
            autoComplete="off"
            autoCapitalize="characters"
            required
            aria-invalid={erro === null ? undefined : true}
            aria-describedby="planilha-protocolo-dica"
          />
          <small id="planilha-protocolo-dica">{R.atalho_dica}</small>
          {erro === null ? null : <p className={px('campo__erro')}>{erro}</p>}
        </div>
        <div>
          <button className={px('botao botao--contorno')} type="submit">
            {R.atalho_abrir}
          </button>
        </div>
      </form>
    </section>
  )
}
