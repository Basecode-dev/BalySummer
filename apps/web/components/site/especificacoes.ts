import { imagemDaFaixa } from '@/lib/cartela/recompensas'
import { FAIXAS } from './conteudo.ts'

/**
 * Prêmios no site: o nome e a foto que o administrador cadastrou em cada faixa (brindes_especificacao, leitura
 * pública), casados com as 8 faixas do regulamento pelos pontos. A carta pública mostra os pontos, a foto e o nome
 * (08/11, decisão do responsável: só com o nome ficava feio); sem foto, a arte do colega de cada brinde, a mesma da
 * cartela. A descrição fica só no `/app` (Recompensas). Puro (serve à página estática e aos testes).
 */

export interface FaixaDoServidor {
  readonly faixa_pontos: number
  readonly nome?: string | null
  readonly imagem_url?: string | null
}

/** Por pontos da faixa (a primeira de cada pontuação vence, na ordem do servidor), só os nomes preenchidos. */
export function nomesPorPontos(faixas: readonly FaixaDoServidor[]): ReadonlyMap<number, string> {
  const mapa = new Map<number, string>()
  const vistas = new Set<number>()
  for (const f of faixas) {
    if (vistas.has(f.faixa_pontos)) continue
    vistas.add(f.faixa_pontos)
    const nome = f.nome?.trim() ?? ''
    if (nome !== '') mapa.set(f.faixa_pontos, nome)
  }
  return mapa
}

/** Por pontos da faixa (a primeira de cada pontuação, como no nome), só as fotos preenchidas. */
export function imagensPorPontos(faixas: readonly FaixaDoServidor[]): ReadonlyMap<number, string> {
  const mapa = new Map<number, string>()
  const vistas = new Set<number>()
  for (const f of faixas) {
    if (vistas.has(f.faixa_pontos)) continue
    vistas.add(f.faixa_pontos)
    const url = f.imagem_url?.trim() ?? ''
    if (url !== '') mapa.set(f.faixa_pontos, url)
  }
  return mapa
}

export interface CartaDoPremio {
  readonly pontos: number
  readonly nome: string
  /** A foto cadastrada ou a arte do colega; `null` só numa faixa sem nenhuma das duas. */
  readonly imagem: string | null
}

/**
 * As 8 cartas da página de prêmios, na ordem do Anexo II: o nome cadastrado ou, sem cadastro, o do Anexo II; a foto
 * cadastrada ou, sem ela, a arte do colega.
 */
export function montarCartasDosPremios(
  nomes: ReadonlyMap<number, string>,
  imagens: ReadonlyMap<number, string> = new Map(),
): CartaDoPremio[] {
  return FAIXAS.map(({ pontos, brinde }) => ({
    pontos,
    nome: nomes.get(pontos) ?? brinde,
    imagem: imagemDaFaixa(pontos, imagens.get(pontos)),
  }))
}
