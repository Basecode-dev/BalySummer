'use client'

import { useEffect, useRef, useState } from 'react'
import { rotulosDoParticipante as r } from '@/lib/mensagens'
import { AvisosDoPerfil, avisosDosDados } from './AvisosDoPerfil.tsx'
import type { AvisoDoPerfil } from './AvisosDoPerfil.tsx'
import { cx } from './colega.ts'
import { JanelaDados } from './JanelaDados.tsx'

/**
 * O botão "Editar meus dados" do cartão "Meus dados" (S-11), que abre a janela dos dados (senha e Turnstile `perfil`),
 * e o que mudou depois de salvar ("Dados atualizados.", com as contagens dos brindes), numa região `role="status"`.
 * Nome e nascimento são os que a página já mostra: nada novo sai do servidor.
 */
export function DadosDoPerfil({
  nome,
  nascimento,
  nonce,
}: {
  readonly nome: string
  /** `AAAA-MM-DD`. */
  readonly nascimento: string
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
    <>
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
        {r.dados_editar}
      </button>
      <JanelaDados
        aberta={aberta}
        aoFechar={() => {
          setAberta(false)
        }}
        aoSalvar={(dados) => {
          setAvisos(avisosDosDados(dados))
        }}
        nome={nome}
        nascimento={nascimento}
        nonce={nonce}
      />
    </>
  )
}
