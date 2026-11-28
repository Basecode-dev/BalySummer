'use client'

import { useState } from 'react'
import type { CSSProperties } from 'react'
import { px } from '@/components/painel/colega'
import { MOTIVOS_INTERNOS, TEXTOS_DOS_MOTIVOS_INTERNOS } from '@baly/core/moderacao/esquemas'
import type { MotivoInterno } from '@baly/core/moderacao/esquemas'
import { rotulosDaPlanilha } from '@/lib/mensagens'

/**
 * O conteúdo da janela "Recusar cupom" da moderação. Recusa única (10/11): o participante não vê motivo; o banco grava
 * o genérico. S-24 (27/11, decisão do responsável com a Baly): o auditor escolhe o **motivo interno** da lista do
 * núcleo, que só a equipe vê (na planilha de participantes); sem ele, o botão fica desligado (o serviço também recusa,
 * `motivo_obrigatorio`). "Suspeita de fraude" não sinaliza a conta.
 */
const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export interface PropsFormDaRecusa {
  readonly enviando: boolean
  readonly aoRecusar: (motivo: MotivoInterno) => void
}

export function FormDaRecusa({ enviando, aoRecusar }: PropsFormDaRecusa) {
  const [motivo, setMotivo] = useState<MotivoInterno | null>(null)

  return (
    <form
      className={px('pilha')}
      style={g('14px')}
      onSubmit={(e) => {
        e.preventDefault()
        if (motivo !== null) aoRecusar(motivo)
      }}
    >
      <p className={px('peq suave')}>
        O participante vê só que o cupom foi recusado, sem motivo, e não pode reenviar este documento.
      </p>
      <div className={px('pilha')} style={g('8px')}>
        <b id="recusa-motivo">{rotulosDaPlanilha.recusar_motivo}</b>
        <div className={px('opcoes')} role="radiogroup" aria-labelledby="recusa-motivo" aria-required="true">
          {MOTIVOS_INTERNOS.map((m) => (
            <label key={m} className={px('opcao')}>
              <input
                type="radio"
                name="motivo_interno"
                value={m}
                checked={motivo === m}
                onChange={() => {
                  setMotivo(m)
                }}
              />
              <span>{TEXTOS_DOS_MOTIVOS_INTERNOS[m]}</span>
            </label>
          ))}
        </div>
        <p className={px('mini suave')}>{rotulosDaPlanilha.recusar_fraude}</p>
      </div>
      <button className={px('botao botao--bloco')} type="submit" disabled={motivo === null || enviando}>
        Recusar cupom
      </button>
    </form>
  )
}
