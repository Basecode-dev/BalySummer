/**
 * Leitura dos argumentos das Server Actions do painel, **campo a campo** (guia do front §4.1 e §5.6): nunca
 * `{ ...dados }` do cliente. Tudo que chega é não confiável; aqui só se converte o formato (texto, número) e o serviço
 * revalida com o Zod dele. O que não é do formato esperado passa cru, para o Zod recusar com o código do campo
 * (`quantidade_invalida`, `motivo_obrigatorio`…), em vez de a ação inventar um erro.
 *
 * Módulo puro (sem `'use server'`): um arquivo de ações só exporta ações.
 */

/** O texto de um campo do formulário; ausente ou arquivo vira `''`. */
export function texto(form: FormData, nome: string): string {
  const valor = form.get(nome)
  return typeof valor === 'string' ? valor : ''
}

/** Um argumento solto (chamada direta da ação pelo cliente): só texto passa; o resto vira `''`. */
export function comoTexto(valor: unknown): string {
  return typeof valor === 'string' ? valor : ''
}

const INTEIRO = /^\s*-?\d{1,12}\s*$/

/** Inteiro em texto (`"12"`) vira número; número inteiro passa; o resto passa cru e o Zod recusa. */
export function comoInteiro(valor: unknown): unknown {
  if (typeof valor === 'number') return Number.isInteger(valor) ? valor : String(valor)
  if (typeof valor === 'string' && INTEIRO.test(valor)) return Number(valor.trim())
  return typeof valor === 'string' ? valor : ''
}

export function inteiro(form: FormData, nome: string): unknown {
  return comoInteiro(texto(form, nome))
}

/** Campo opcional: vazio (ou só espaços) não vai na entrada. */
export function opcional(form: FormData, nome: string): string | undefined {
  const valor = texto(form, nome)
  return valor.trim() === '' ? undefined : valor
}

const DECIMAL = /^\d{1,9}(\.\d{1,2})?$/

/**
 * Valor em reais como a pessoa digita (`1.234,56`, `1234,56` ou `1234.56`) vira número; o resto passa cru (o Zod do
 * serviço recusa). Com vírgula, o ponto é separador de milhar.
 */
export function comoDecimal(valor: unknown): unknown {
  if (typeof valor === 'number') return valor
  if (typeof valor !== 'string') return ''
  const limpo = valor.trim().replace(/\s/g, '')
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo
  return DECIMAL.test(normalizado) ? Number(normalizado) : valor
}

export function decimal(form: FormData, nome: string): unknown {
  return comoDecimal(texto(form, nome))
}

/** Acrescenta a chave só quando o valor existe (`exactOptionalPropertyTypes`: nada de `chave: undefined`). */
export function se<K extends string, V>(chave: K, valor: V | undefined): Partial<Record<K, V>> {
  return valor === undefined ? {} : ({ [chave]: valor } as Partial<Record<K, V>>)
}

/** Um campo de um objeto que veio do cliente (chamada direta da ação), sem herdar nada do protótipo. */
export function campoDe(origem: unknown, nome: string): unknown {
  if (typeof origem !== 'object' || origem === null || !Object.hasOwn(origem, nome)) return undefined
  return (origem as Record<string, unknown>)[nome]
}

/**
 * Os itens de uma correção só para menos (moderação e reavaliação): só `sku` e `qtd_aprovada` de cada um (até 60; o
 * serviço aceita até 50). Sem lista, vazio (o Zod do serviço recusa).
 */
export function itensCorrigidos(valor: unknown): { sku: string; qtd_aprovada: unknown }[] | string {
  if (!Array.isArray(valor)) return ''
  return valor.slice(0, 60).map((item: unknown) => ({
    sku: comoTexto(campoDe(item, 'sku')),
    qtd_aprovada: comoInteiro(campoDe(item, 'qtd_aprovada')),
  }))
}

/** S-26: os itens da correção dos pontos (o produto e a quantidade como estão na foto); o núcleo valida. */
export function itensDaCorrecao(valor: unknown): { sku: string; qtd: unknown }[] | string {
  if (!Array.isArray(valor)) return ''
  return valor.slice(0, 60).map((item: unknown) => ({
    sku: comoTexto(campoDe(item, 'sku')),
    qtd: comoInteiro(campoDe(item, 'qtd')),
  }))
}
