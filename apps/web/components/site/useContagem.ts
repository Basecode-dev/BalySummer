import { useEffect, useState } from 'react'

/**
 * Segundos que faltam até `alvoMs` (reenvio do código, bloqueio do entrar), atualizados a cada segundo a partir do
 * relógio. `null` = sem contagem. Para o leitor de tela, quem anuncia é o texto de estado, não cada segundo.
 */
export function useSegundosAte(alvoMs: number | null): number {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (alvoMs === null) return undefined
    setAgora(Date.now())
    const relogio = setInterval(() => {
      setAgora(Date.now())
    }, 1000)
    return () => {
      clearInterval(relogio)
    }
  }, [alvoMs])
  return alvoMs === null ? 0 : Math.max(0, Math.ceil((alvoMs - agora) / 1000))
}
