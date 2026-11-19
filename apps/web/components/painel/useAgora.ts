'use client'

import { useEffect, useState } from 'react'

/**
 * O relógio do navegador para as contagens (reserva de 30 min, sessão de 8 h). Começa `null` (o servidor e a primeira
 * renderização do cliente mostram o mesmo texto, sem erro de hidratação) e anda a cada `intervaloMs`.
 */
export function useAgora(intervaloMs = 1000): number | null {
  const [agora, setAgora] = useState<number | null>(null)
  useEffect(() => {
    setAgora(Date.now())
    const relogio = setInterval(() => {
      setAgora(Date.now())
    }, intervaloMs)
    return () => {
      clearInterval(relogio)
    }
  }, [intervaloMs])
  return agora
}
