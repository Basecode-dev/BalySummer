/**
 * Visor da foto do cupom no painel (08/11, decisão do responsável): com zoom, o auditor arrasta a foto para ver as
 * outras partes. O deslocamento vai até a borda da foto (o tamanho dela no visor, antes do zoom) chegar à borda do
 * visor; sem zoom, a foto fica no centro. Girada de lado (90° ou 270°), largura e altura trocam. Puro, para o teste.
 */
export interface Deslocamento {
  readonly x: number
  readonly y: number
}

export function limitarDeslocamento(
  desejado: Deslocamento,
  escala: number,
  largura: number,
  altura: number,
  giro: number,
): Deslocamento {
  if (escala <= 1) return { x: 0, y: 0 }
  const deLado = giro % 180 !== 0
  const maxX = ((escala - 1) * (deLado ? altura : largura)) / 2
  const maxY = ((escala - 1) * (deLado ? largura : altura)) / 2
  return {
    x: Math.max(-maxX, Math.min(maxX, desejado.x)),
    y: Math.max(-maxY, Math.min(maxY, desejado.y)),
  }
}
