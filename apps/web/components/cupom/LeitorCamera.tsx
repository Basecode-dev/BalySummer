'use client'

import { useEffect, useRef } from 'react'
import { lerDaCamera } from '@/lib/qr/leitor'
import type { Detector } from '@/lib/qr/leitor'
import estilos from './cupom.module.css'

/**
 * Câmera ao vivo (K1): pede a câmera só quando monta (o passo da chave, por ação da pessoa), lê a cada ~200 ms e para
 * as trilhas ao ler, ao desmontar e quando a aba fica oculta. O texto lido vai para `aoLer` e não sai do aparelho.
 * Nunca troca de rota durante a leitura (iPhone instalado revoga a câmera a cada navegação).
 */
export function LeitorCamera({
  detector,
  dica,
  aoLer,
  aoFalhar,
}: {
  readonly detector: Detector
  readonly dica: string
  readonly aoLer: (texto: string) => void
  readonly aoFalhar: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const avisos = useRef({ aoLer, aoFalhar })

  useEffect(() => {
    avisos.current = { aoLer, aoFalhar }
  })

  useEffect(() => {
    const controle = new AbortController()
    let fluxo: MediaStream | null = null

    function parar(): void {
      controle.abort()
      for (const trilha of fluxo?.getTracks() ?? []) trilha.stop()
      fluxo = null
    }

    function aoMudarVisibilidade(): void {
      if (document.visibilityState === 'hidden') {
        parar()
        avisos.current.aoFalhar()
      }
    }

    async function iniciar(): Promise<void> {
      const el = video.current
      if (el === null) return
      try {
        fluxo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (controle.signal.aborted) {
          parar()
          return
        }
        el.srcObject = fluxo
        await el.play()
        const texto = await lerDaCamera(el, detector, controle.signal)
        parar()
        if (texto !== null) avisos.current.aoLer(texto)
      } catch {
        parar()
        if (!controle.signal.aborted) avisos.current.aoFalhar()
      }
    }

    document.addEventListener('visibilitychange', aoMudarVisibilidade)
    void iniciar()
    return () => {
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
      parar()
    }
  }, [detector])

  return (
    <div className={estilos.leitor}>
      <video ref={video} playsInline muted aria-hidden="true" />
      <p className={estilos.leitorDica} role="status">
        {dica}
      </p>
    </div>
  )
}
