'use client'

import { useEffect, useRef } from 'react'
import { cx } from '@/components/app/colega'
import { lerDaCamera } from '@/lib/qr/leitor'
import type { Detector } from '@/lib/qr/leitor'

/**
 * O leitor do `app-cupom.html` do colega (`.leitor`: a moldura, a linha que varre e "Aponte a câmera para o QR code"),
 * com a câmera de verdade por baixo da moldura. Pede a câmera quando `ativa`, lê a cada ~200 ms e para as trilhas ao
 * ler, ao desligar, ao desmontar e quando a aba fica oculta. O texto lido vai para `aoLer` e não sai do aparelho.
 * Nunca troca de rota durante a leitura (iPhone instalado revoga a câmera a cada navegação).
 */
export function LeitorCamera({
  detector,
  ativa,
  aviso,
  aoLer,
  ignorar,
  aoFalhar,
}: {
  /** Sem leitor no navegador: só a moldura, com o aviso. */
  readonly detector: Detector | null
  readonly ativa: boolean
  /** Texto no lugar de "Aponte a câmera…" (ex.: câmera recusada). */
  readonly aviso: string | null
  readonly aoLer: (texto: string) => void
  /** Leitura a ignorar (o mesmo código que acabou de ser recusado): a câmera segue lendo. */
  readonly ignorar?: (texto: string) => boolean
  readonly aoFalhar: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const avisos = useRef({ aoLer, ignorar, aoFalhar })

  useEffect(() => {
    avisos.current = { aoLer, ignorar, aoFalhar }
  })

  useEffect(() => {
    if (!ativa || detector === null) return
    const leitor = detector
    const controle = new AbortController()
    let fluxo: MediaStream | null = null

    function parar(): void {
      controle.abort()
      for (const trilha of fluxo?.getTracks() ?? []) trilha.stop()
      fluxo = null
      if (video.current !== null) video.current.srcObject = null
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
        let texto = await lerDaCamera(el, leitor, controle.signal)
        while (texto !== null && avisos.current.ignorar?.(texto) === true) {
          await new Promise((resolver) => setTimeout(resolver, 300))
          texto = await lerDaCamera(el, leitor, controle.signal)
        }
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
  }, [detector, ativa])

  return (
    <div className={cx('leitor')} role="img" aria-label={aviso ?? 'Câmera do celular'} style={{ isolation: 'isolate' }}>
      <video
        ref={video}
        playsInline
        muted
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, zIndex: -1, width: '100%', height: '100%', objectFit: 'cover' }}
      />
      <span>{aviso ?? 'Aponte a câmera para o QR code'}</span>
    </div>
  )
}
