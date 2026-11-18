'use client'

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { AvisosDoPerfil, avisosDoEndereco } from './AvisosDoPerfil.tsx'
import type { AvisoDoPerfil } from './AvisosDoPerfil.tsx'
import { cx } from './colega.ts'
import { JanelaEndereco } from './JanelaEndereco.tsx'

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * O endereço do perfil: o resumo **mascarado** que o servidor manda e o botão visível "Alterar endereço" (ou
 * "Cadastrar endereço"), que abre a janela do endereço (com a senha e o Turnstile). S-11: serve à linha "Endereço" do
 * Perfil e ao atalho das Recompensas; depois de salvar, diz "Endereço salvo." e, quando há, quantos brindes em
 * conferência receberam o endereço novo e quantos já estão com a logística (fale com o atendimento). S-12: e quantos
 * brindes que aguardavam o endereço e o celular foram liberados para o envio.
 */
export function EnderecoDoPerfil({
  resumo,
  nonce,
}: {
  readonly resumo: string | null
  readonly nonce: string | undefined
}) {
  const [aberta, setAberta] = useState(false)
  const [avisos, setAvisos] = useState<readonly AvisoDoPerfil[] | null>(null)
  const avisosRef = useRef<HTMLDivElement>(null)
  // Depois de salvar, a janela fecha e devolve o foco ao botão; este efeito (do pai, depois do da janela) leva o foco
  // ao resultado, para o leitor de tela ler o que mudou.
  useEffect(() => {
    if (avisos !== null) avisosRef.current?.focus()
  }, [avisos])
  return (
    <div className={cx('pilha')} style={g('8px')}>
      <span>{resumo ?? 'Nenhum endereço cadastrado'}</span>
      {avisos === null ? null : <AvisosDoPerfil ref={avisosRef} avisos={avisos} />}
      <button
        className={cx('botao botao--contorno botao--peq')}
        type="button"
        style={{ justifySelf: 'start' }}
        onClick={() => {
          setAvisos(null)
          setAberta(true)
        }}
      >
        {resumo === null ? r.endereco_cadastrar : r.endereco_alterar}
      </button>
      <JanelaEndereco
        aberta={aberta}
        aoFechar={() => {
          setAberta(false)
        }}
        nonce={nonce}
        aoSalvar={(contagens) => {
          setAvisos(avisosDoEndereco(contagens))
        }}
      />
    </div>
  )
}
