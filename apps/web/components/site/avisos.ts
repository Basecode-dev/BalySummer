import 'client-only'

/**
 * Aviso de uma tela do site para a seguinte, **em memória do navegador** (como a `lib/estado.ts` da base: nunca URL,
 * cookie nem armazenamento). Hoje só um: senha redefinida (E3) → `/entrar` mostra a confirmação. Recarregou, sumiu.
 */
export type AvisoDoSite = 'senha_redefinida'

let pendente: AvisoDoSite | null = null

export function deixarAviso(aviso: AvisoDoSite): void {
  pendente = aviso
}

/** Lê e apaga. */
export function tomarAviso(): AvisoDoSite | null {
  const aviso = pendente
  pendente = null
  return aviso
}
