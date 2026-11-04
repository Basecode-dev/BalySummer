import 'server-only'
import type { LeiturasPublicas } from '@baly/core/leituras'
import { chamadorSeguro, criarChamadorPublico } from './chamar.ts'
import type { ChamadorPublico } from './chamar.ts'
import { contextoDoServidor } from './contexto.ts'
import { nucleo } from './nucleo.ts'

/**
 * Leituras públicas para as páginas **estáticas** (build e revalidação): contexto do próprio servidor, sem
 * `cookies()` nem `headers()` (senão a página vira dinâmica, e página pública dinâmica é bug). Exemplo:
 *
 *   const { chamar, leituras } = publico()
 *   const [catalogo, regras] = await Promise.all([chamar(leituras.catalogo, {}), chamar(leituras.regras, {})])
 */
export interface Publico extends ChamadorPublico {
  readonly leituras: LeiturasPublicas
}

export function publico(): Publico {
  const chamador = chamadorSeguro(() => criarChamadorPublico(nucleo().deps, contextoDoServidor()))
  const leituras = (() => {
    try {
      return nucleo().publicas
    } catch {
      // Sem ambiente: as leituras também falham fechado, cada uma com `erro_interno` pelo `chamadorQueFalha`.
      return LEITURAS_INDISPONIVEIS
    }
  })()
  return { chamar: (servico, entrada) => chamador.chamar(servico, entrada), leituras }
}

const indisponivel = () => Promise.resolve({ ok: false as const, erro: 'erro_interno' as const })
const LEITURAS_INDISPONIVEIS: LeiturasPublicas = { catalogo: indisponivel, regras: indisponivel, premios: indisponivel }
