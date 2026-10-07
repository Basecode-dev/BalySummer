import { z } from 'zod'
import type { Env } from '../config/env.ts'
import { criarClientePublico } from '../db/clientes.ts'

const ProdutoSchema = z.object({
  sku: z.string(),
  nome: z.string(),
  embalagem: z.string(),
  pontos: z.number().int().positive(),
  acelerador: z.boolean(),
  ativo: z.boolean(),
})
export type Produto = z.infer<typeof ProdutoSchema>

export class CatalogoIndisponivelError extends Error {
  constructor() {
    super('Não foi possível ler o catálogo de produtos agora.')
    this.name = 'CatalogoIndisponivelError'
  }
}

/** A resposta da API é dado não confiável: só passa adiante o que tem o formato esperado. */
export function interpretarProdutos(linhas: unknown): Produto[] {
  return z.array(ProdutoSchema).parse(linhas)
}

/**
 * Catálogo de produtos participantes, lido como o site público lê: com a chave publicável e sem sessão. O limite do
 * antifraude (`qtd_alerta`) não está no GRANT e não pode ser pedido aqui.
 */
export async function listarProdutos(env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>): Promise<Produto[]> {
  const { data, error } = await criarClientePublico(env)
    .from('products')
    .select('sku, nome, embalagem, pontos, acelerador, ativo')
    .order('ordem')
    .limit(200)
  if (error !== null) throw new CatalogoIndisponivelError()
  return interpretarProdutos(data)
}
