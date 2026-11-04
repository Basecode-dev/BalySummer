import 'server-only'
import { cache } from 'react'
import { publico } from '@/lib/servicos'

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

/** O canal de atendimento, se houver (opcional: falha da leitura = sem link). */
export async function lerSuporteUrl(): Promise<string | null> {
  const regras = await lerRegras()
  return regras.ok ? regras.dados.suporte_url : null
}
