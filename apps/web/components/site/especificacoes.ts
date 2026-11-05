import { FAIXAS } from './conteudo.ts'

/**
 * Prêmios no site: o nome que o administrador cadastrou em cada faixa (brindes_especificacao, leitura pública), casado
 * com as 8 faixas do regulamento pelos pontos. A foto e a descrição ficam só no `/app` (Recompensas), como no mockup
 * do colega; a carta pública tem só os pontos e o nome. Puro (serve à página estática e aos testes).
 */

export interface FaixaDoServidor {
  readonly faixa_pontos: number
  readonly nome?: string | null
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

export interface CartaDoPremio {
  readonly pontos: number
  readonly nome: string
}

/** As 8 cartas da página de prêmios, na ordem do Anexo II: o nome cadastrado ou, sem cadastro, o do Anexo II. */
export function montarCartasDosPremios(nomes: ReadonlyMap<number, string>): CartaDoPremio[] {
  return FAIXAS.map(({ pontos, brinde }) => ({ pontos, nome: nomes.get(pontos) ?? brinde }))
}
