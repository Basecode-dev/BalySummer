import 'server-only'
import { cache } from 'react'
import { publico } from '@/lib/servicos'
import { especificacoesPorPontos } from './especificacoes.ts'
import type { EspecificacaoDoBrinde } from './especificacoes.ts'

/**
 * Leituras públicas do site (CONTRATO-TELAS S3 e S4), pelo `publico()`: sem `cookies()` nem `headers()`, as páginas
 * continuam estáticas (○) e revalidadas a cada 60 s. `cache()`: o rodapé e a página que pedem o mesmo `regras` na
 * mesma renderização chamam o serviço uma vez só.
 */
export const lerRegras = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.regras, {})
})

export const lerCatalogo = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.catalogo, {})
})

/**
 * brindes_especificacao: a descrição e a foto de cada faixa ativa (as que o administrador cadastrou no painel), por
 * pontos. Falha da leitura = mapa vazio: a página mostra só o que o regulamento diz, com as artes do colega.
 */
export async function lerEspecificacoesDosBrindes(): Promise<ReadonlyMap<number, EspecificacaoDoBrinde>> {
  const { chamar, leituras } = publico()
  const premios = await chamar(leituras.premios, {})
  return premios.ok ? especificacoesPorPontos(premios.dados) : new Map()
}

export interface RegrasDoSite {
  /** Canal de atendimento (nulo enquanto a Baly não informar: P-172). */
  readonly suporteUrl: string | null
  /** Documentos fiscais aceitos (`['nfce', 'nfe']` desde a R1); vazio se a leitura falhar. */
  readonly modelosAceitos: readonly string[]
}

/** O que o site usa do `regras`. Tudo opcional: falha da leitura = sem o link e sem a pergunta dos documentos. */
export async function lerRegrasDoSite(): Promise<RegrasDoSite> {
  const regras = await lerRegras()
  return regras.ok
    ? { suporteUrl: regras.dados.suporte_url, modelosAceitos: regras.dados.modelos_aceitos }
    : { suporteUrl: null, modelosAceitos: [] }
}
