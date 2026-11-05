import { z } from 'zod'
import type { RespostaSql } from '../db/dbAdmin.ts'

/**
 * O resumo da fila de saída de e-mails (`email_saida_resumo`, só `service_role`): só contagens e os códigos de erro
 * (lista fechada pelo CHECK do banco), para a CLI e o monitoramento. Nenhum destinatário, protocolo ou id.
 */
const RESUMO = z.object({
  pendentes: z.int().min(0),
  em_envio: z.int().min(0),
  enviados: z.int().min(0),
  desistidos: z.int().min(0),
  pendente_mais_antigo_min: z.int().min(0),
  por_erro: z.record(z.string().regex(/^[a-z][a-z_]{0,39}$/), z.int().min(0)),
})
export type ResumoDaFila = z.output<typeof RESUMO>

export async function resumoDaFila(
  rpc: (funcao: string, args: Readonly<Record<string, unknown>>) => Promise<RespostaSql>,
): Promise<ResumoDaFila> {
  const r = await rpc('email_saida_resumo', {})
  if (r.error !== null) throw new Error(`email_saida_resumo: sqlstate ${r.error.code ?? '?'}`)
  return RESUMO.parse(r.data)
}
