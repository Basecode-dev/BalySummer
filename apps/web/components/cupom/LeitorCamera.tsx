'use client'

import { useEffect, useRef } from 'react'
import { cx } from '@/components/app/colega'
import { criarControleDaCamera } from '@/lib/qr/camera'
import { lerDaCamera } from '@/lib/qr/leitor'
import type { Detector } from '@/lib/qr/leitor'

/**
 * O leitor do `app-cupom.html` do colega (`.leitor`: a moldura, a linha que varre e "Aponte a câmera para o QR code"),
 * com a câmera de verdade por baixo da moldura. Pede a câmera quando `ativa` e lê a cada ~200 ms; o ciclo (parar com a
 * aba oculta e abrir de novo quando ela volta; seguir lendo depois de um código recusado) é o `criarControleDaCamera`
 * (09/11). O texto lido vai para `aoLer` e não sai do aparelho.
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
    const camera = criarControleDaCamera({
      async abrir() {
        const el = video.current
        if (el === null) throw new Error('sem_video')
        const fluxo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        const pararTrilhas = () => {
          for (const trilha of fluxo.getTracks()) trilha.stop()
          if (video.current !== null) video.current.srcObject = null
        }
        try {
          el.srcObject = fluxo
          await el.play()
        } catch (erro) {
          pararTrilhas()
          throw erro
        }
        return { parar: pararTrilhas }
      },
      ler(sinal) {
        const el = video.current
        return el === null ? Promise.resolve(null) : lerDaCamera(el, leitor, sinal)
      },
      aoLer: (texto) => {
        avisos.current.aoLer(texto)
      },
      ignorar: (texto) => avisos.current.ignorar?.(texto) === true,
      aoFalhar: () => {
        avisos.current.aoFalhar()
      },
    })

    function aoMudarVisibilidade(): void {
      camera.visibilidade(document.visibilityState === 'hidden' ? 'hidden' : 'visible')
    }

    document.addEventListener('visibilitychange', aoMudarVisibilidade)
    camera.iniciar()
    return () => {
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
      camera.encerrar()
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
