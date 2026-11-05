import { imagemDaFaixa } from '@/lib/cartela/recompensas'
import { FAIXAS } from './conteudo.ts'

/**
 * Prêmios no site (brindes_especificacao): o nome, a descrição e a foto que o administrador cadastrou em cada faixa,
 * casados com as 8 faixas do regulamento pelos pontos. Puro (serve à página estática e aos testes).
 */

export interface EspecificacaoDoBrinde {
  /** O nome que o administrador deu ao brinde; nulo sem nome. */
  readonly nome: string | null
  /** O que vem no brinde (texto simples, com quebras de linha); nula sem descrição. */
  readonly descricao: string | null
  /** URL pública da foto (bucket `premios`, montada pelo servidor); nula sem foto. */
  readonly imagemUrl: string | null
}

export interface FaixaDoServidor {
  readonly faixa_pontos: number
  readonly nome?: string | null
  readonly descricao: string | null
  readonly imagem_url: string | null
}

const FOTO_DO_STORAGE = /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/public\/premios\//
const FOTO_LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/storage\/v1\/object\/public\/premios\//

function preenchido(texto: string | null | undefined): string | null {
  const limpo = texto?.trim() ?? ''
  return limpo === '' ? null : limpo
}

/**
 * Por pontos da faixa (a primeira de cada pontuação vence, na ordem do servidor), só o que tem nome, descrição ou
 * foto. Foto fora do bucket público do Supabase é ignorada (a CSP da página também não a carregaria).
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
    const nome = preenchido(f.nome)
    const descricao = preenchido(f.descricao)
    if (nome === null && descricao === null && imagemUrl === null) continue
    mapa.set(f.faixa_pontos, { nome, descricao, imagemUrl })
  }
  return mapa
}

export interface CartaDoPremio {
  readonly pontos: number
  readonly nome: string
  readonly descricao: string | null
  /** A foto cadastrada ou, sem ela, a arte do colega para a faixa (a mesma do painel). */
  readonly imagem: string | null
  /** A imagem é a foto do banco (Storage), não uma arte do site. */
  readonly daFoto: boolean
}

/**
 * As 8 cartas da página de prêmios, na ordem do Anexo II: o que o administrador cadastrou e, sem cadastro, o nome do
 * Anexo II e a arte do colega pela pontuação.
 */
export function montarCartasDosPremios(especificacoes: ReadonlyMap<number, EspecificacaoDoBrinde>): CartaDoPremio[] {
  return FAIXAS.map(({ pontos, brinde }) => {
    const e = especificacoes.get(pontos)
    const foto = e?.imagemUrl ?? null
    return {
      pontos,
      nome: e?.nome ?? brinde,
      descricao: e?.descricao ?? null,
      imagem: imagemDaFaixa(pontos, foto),
      daFoto: foto !== null,
    }
  })
}
