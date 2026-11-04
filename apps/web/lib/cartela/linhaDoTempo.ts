/**
 * Linha do tempo de um brinde concedido (S-09; regulamento 9.1 a 9.3): as etapas que já aconteceram (com data, dos
 * `eventos`) e as que ainda faltam até a entrega. Puro.
 */

/** O caminho do brinde depois de ter endereço: conferido pela logística, separado, postado e entregue. */
export const CAMINHO_DO_BRINDE = ['solicitado', 'aprovado', 'separado', 'enviado', 'entregue'] as const

/** Estados que encerram o caminho: depois deles não há etapa por vir. */
const FINAIS = new Set(['entregue', 'cancelado'])

export type EtapaDoCaminho = (typeof CAMINHO_DO_BRINDE)[number]

/** As etapas que ainda faltam, na ordem, a partir do status atual (nenhuma se entregue ou cancelado). */
export function etapasRestantes(status: string): EtapaDoCaminho[] {
  if (FINAIS.has(status)) return []
  if (status === 'aguardando_endereco') return [...CAMINHO_DO_BRINDE]
  const posicao = CAMINHO_DO_BRINDE.findIndex((etapa) => etapa === status)
  return posicao < 0 ? [] : CAMINHO_DO_BRINDE.slice(posicao + 1)
}
