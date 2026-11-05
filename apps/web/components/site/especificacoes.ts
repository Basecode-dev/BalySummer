/**
 * Especificação dos brindes no site (brindes_especificacao): a descrição e a foto que o administrador cadastrou em
 * cada faixa, casadas com as 8 faixas do regulamento pelos pontos. Puro (serve à página estática e aos testes).
 */

export interface EspecificacaoDoBrinde {
  /** O que vem no brinde (texto simples, com quebras de linha); nula sem descrição. */
  readonly descricao: string | null
  /** URL pública da foto (bucket `premios`, montada pelo servidor); nula sem foto. */
  readonly imagemUrl: string | null
}

export interface FaixaDoServidor {
  readonly faixa_pontos: number
  readonly descricao: string | null
  readonly imagem_url: string | null
}

const FOTO_DO_STORAGE = /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/public\/premios\//
const FOTO_LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/storage\/v1\/object\/public\/premios\//

/**
 * Por pontos da faixa (a primeira de cada pontuação vence, na ordem do servidor), só o que tem descrição ou foto. Foto
 * fora do bucket público do Supabase é ignorada (a CSP da página também não a carregaria).
 */
export function especificacoesPorPontos(
  faixas: readonly FaixaDoServidor[],
): ReadonlyMap<number, EspecificacaoDoBrinde> {
  const mapa = new Map<number, EspecificacaoDoBrinde>()
  const vistas = new Set<number>()
  for (const f of faixas) {
    if (vistas.has(f.faixa_pontos)) continue
    vistas.add(f.faixa_pontos)
    const imagemUrl =
      f.imagem_url !== null && (FOTO_DO_STORAGE.test(f.imagem_url) || FOTO_LOCAL.test(f.imagem_url))
        ? f.imagem_url
        : null
    if (f.descricao === null && imagemUrl === null) continue
    mapa.set(f.faixa_pontos, { descricao: f.descricao, imagemUrl })
  }
  return mapa
}
