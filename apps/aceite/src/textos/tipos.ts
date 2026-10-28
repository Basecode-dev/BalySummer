/**
 * Forma dos textos explicativos do front de aceite. Ficam em TypeScript (e não no JavaScript da página) para que um
 * teste confira que cada explicação de passo está alinhada com o passo que o roteiro da CLI de fato roda
 * (`textos.test.ts`). O servidor os entrega à página em `/textos.json`.
 */

export type Papel = 'participante' | 'auditor' | 'logistica' | 'gestao' | 'leitura'

/** Um passo, explicado antes de rodar, em quatro perguntas. */
export interface ExplicacaoDoPasso {
  /** Exatamente como a CLI devolve em `passos[].comando` (ex.: `cupom enviar`). */
  readonly comando: string
  /** Nome amigável do passo. */
  readonly titulo: string
  readonly quem: Papel
  /** O que a pessoa faria no site real. */
  readonly site: string
  /** O que o sistema faz por dentro: serviço, função do banco, tabelas. */
  readonly dentro: string
  /** Que proteção age ali. */
  readonly protecao: string
  /** O que conferir no resultado. */
  readonly conferir: string
}

export interface Roteiro {
  /** O identificador da lista branca (`roteiro-1`). */
  readonly id: string
  readonly numero: string
  readonly titulo: string
  readonly resumo: string
  /** A história do roteiro em linguagem de gente, em parágrafos. */
  readonly historia: readonly string[]
  readonly duracao: string
  /** O que a preparação faz (nulo quando o roteiro não tem: o Roteiro 1). */
  readonly preparacao: string | null
  readonly limpeza: string
  readonly passos: readonly ExplicacaoDoPasso[]
}

export interface FaseDeAtaque {
  /** O identificador da lista branca (`ataque-idor`). */
  readonly id: string
  readonly fase: string
  readonly titulo: string
  /** Uma frase: o que a fase tenta. */
  readonly tenta: string
  readonly detalhe: string
  readonly duracao: string
  /** Leva mais de 2 minutos: a página avisa antes. */
  readonly demorada: boolean
}

export interface PassoDoExplorar {
  /** O identificador da lista branca (`explorar-criar`). */
  readonly id: string
  readonly titulo: string
  readonly site: string
  readonly dentro: string
  readonly protecao: string
  readonly conferir: string
  /** `recusa` quando o certo é o sistema dizer não (ex.: o resumo depois de sair). */
  readonly esperado: 'sucesso' | 'recusa'
  /** Só o passo do CEP: a página mostra um campo. */
  readonly comCep?: true
}

export interface CaixaDaFigura {
  readonly titulo: string
  readonly onde: string
  readonly itens: readonly string[]
}

export interface Termo {
  readonly termo: string
  readonly significado: string
}

export interface Inicio {
  readonly oQueE: readonly string[]
  readonly figura: readonly CaixaDaFigura[]
  readonly figuraNota: string
  readonly comoUsar: readonly string[]
  readonly glossario: readonly Termo[]
}

export interface TextosDoFront {
  readonly inicio: Inicio
  readonly explorar: { readonly introducao: readonly string[]; readonly passos: readonly PassoDoExplorar[] }
  readonly roteiros: readonly Roteiro[]
  readonly ataques: { readonly introducao: readonly string[]; readonly fases: readonly FaseDeAtaque[] }
  readonly aceite: { readonly introducao: readonly string[] }
}
