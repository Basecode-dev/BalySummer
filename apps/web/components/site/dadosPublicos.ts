import 'server-only'
import { cache } from 'react'
import { publico } from '@/lib/servicos'
import { imagensPorPontos, nomesPorPontos } from './especificacoes.ts'
import { PERIODO } from './conteudo.ts'
import { montarDatas } from './datas.ts'
import type { DatasDaCampanha } from './datas.ts'

/**
 * Leituras públicas do site (CONTRATO-TELAS S3 e S4), pelo `publico()`: sem `cookies()` nem `headers()`, as páginas
 * continuam estáticas (○) e revalidadas a cada 60 s. `cache()`: o rodapé e a página que pedem o mesmo `regras` na
 * mesma renderização chamam o serviço uma vez só.
 */
export const lerRegras = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.regras, {})
})

/**
 * brindes_especificacao: o nome e a foto de cada faixa ativa (o que o administrador cadastrou no painel), por pontos.
 * Falha da leitura = mapas vazios: a página mostra os nomes do Anexo II e as artes do colega.
 */
export async function lerBrindesDoSite(): Promise<{
  readonly nomes: ReadonlyMap<number, string>
  readonly imagens: ReadonlyMap<number, string>
}> {
  const { chamar, leituras } = publico()
  const premios = await chamar(leituras.premios, {})
  return premios.ok
    ? { nomes: nomesPorPontos(premios.dados), imagens: imagensPorPontos(premios.dados) }
    : { nomes: new Map(), imagens: new Map() }
}

export interface RegrasDoSite {
  /** Canal de atendimento (nulo enquanto a Baly não informar: P-172). */
  readonly suporteUrl: string | null
  /** Período das compras e fim do cadastro (o do regulamento, 4.1 e 12.6, se a leitura falhar). */
  readonly datas: DatasDaCampanha
}

/** As datas do regulamento (4.1 e 12.6): a reserva quando a leitura do `regras` falha (site e área do participante). */
export const DATAS_DO_REGULAMENTO: DatasDaCampanha = {
  inicio: PERIODO.inicio,
  fim: PERIODO.fim,
  cadastroFim: PERIODO.fim,
}

/** O que o site usa do `regras`. Tudo opcional: falha da leitura = sem o link do atendimento e com as datas do regulamento. */
export async function lerRegrasDoSite(): Promise<RegrasDoSite> {
  const regras = await lerRegras()
  return regras.ok
    ? {
        suporteUrl: regras.dados.suporte_url,
        datas: montarDatas(regras.dados, DATAS_DO_REGULAMENTO),
      }
    : { suporteUrl: null, datas: DATAS_DO_REGULAMENTO }
}
