import 'client-only'

/**
 * Passagem de dados entre páginas **sem URL** (guia do front §6.1): memória do navegador, nunca `localStorage`,
 * `sessionStorage`, cookie ou parâmetro de URL. A página de destino lê e apaga (`tomar`). Se a pessoa recarregar, o
 * dado some e a página funciona sem ele (texto genérico).
 *
 * Cada frente acrescenta a sua chave em `Passagens` (só por acréscimo).
 */
export interface Passagens {
  /** Cadastro → `/verificar`: o e-mail (como o serviço devolveu) e os prazos do código. */
  cadastro: { readonly email: string; readonly reenviar_em: string; readonly expira_em: string }
  /** Moderação: a última reserva (para o "Voltar ao cupom" do `reserva_ativa`). */
  reserva: { readonly id: number; readonly protocolo: string; readonly reservado_ate: string }
}

const memoria = new Map<keyof Passagens, Passagens[keyof Passagens]>()

export function guardar<K extends keyof Passagens>(chave: K, valor: Passagens[K]): void {
  memoria.set(chave, valor)
}

/** Lê e apaga: o dado serve a uma página só. */
export function tomar<K extends keyof Passagens>(chave: K): Passagens[K] | null {
  const valor = memoria.get(chave) as Passagens[K] | undefined
  memoria.delete(chave)
  return valor ?? null
}

/** Lê sem apagar (ex.: o `reserva_ativa`, que pode aparecer mais de uma vez). */
export function espiar<K extends keyof Passagens>(chave: K): Passagens[K] | null {
  return (memoria.get(chave) as Passagens[K] | undefined) ?? null
}
