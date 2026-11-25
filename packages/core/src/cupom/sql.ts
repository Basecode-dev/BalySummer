import { z } from 'zod'
import type { MotivoFoto } from '../foto/jpeg.ts'

/**
 * As funções SQL do cupom (migração `cupom_v2`, frente B; S-03 e S-04), todas `service_role`, com `p_user_id` e
 * `p_session_id` passados pelo `servico()` a partir da sessão verificada (D34). Os nomes e parâmetros seguem as specs;
 * o nome da função de reenvio é da B (S-04: "função própria ou parâmetro do `submit_receipt`").
 *
 * | chave            | função                   | parâmetros além da sessão                                                    |
 * |------------------|--------------------------|------------------------------------------------------------------------------|
 * | `checarChave`    | `check_receipt_key`      | `p_access_key`                                                               |
 * | `emitirUpload`   | `issue_upload`           | `p_ip_hash`, `p_device_hash`                                                 |
 * | `reservarUpload` | `claim_upload`           | `p_upload_id`                                                                |
 * | `registrarFoto`  | `register_receipt_photo` | `p_upload_id`, `p_bytes`, `p_largura`, `p_altura`, `p_sha256`, `p_sha256_original` |
 * | `recusarUpload`  | `reject_upload`          | `p_upload_id`, `p_motivo`                                                    |
 * | `enviar`         | `submit_receipt`         | `p_access_key`, `p_items`, `p_foto_ids`, `p_idem`                            |
 * | `reenviar`       | `resubmit_receipt`       | `p_receipt_id`, `p_foto_ids`, `p_idem`                                       |
 * | `corrigir`       | `correct_receipt`        | `p_id`, `p_items`, `p_foto_ids`, `p_idem` (S-14)                             |
 */
export const FUNCOES_SQL_DO_CUPOM = {
  checarChave: 'check_receipt_key',
  emitirUpload: 'issue_upload',
  reservarUpload: 'claim_upload',
  registrarFoto: 'register_receipt_photo',
  recusarUpload: 'reject_upload',
  enviar: 'submit_receipt',
  reenviar: 'resubmit_receipt',
  corrigir: 'correct_receipt',
} as const

/**
 * Lista fechada do `reject_upload`: os motivos do tratamento (`foto/`), a falha do Storage e `erro_interno` (banco e
 * serviço discordam do upload reservado: o upload é encerrado em vez de ficar preso em `processando`).
 */
export type MotivoRecusaUpload = MotivoFoto | 'storage_unavailable' | 'erro_interno'

/** O caminho dos dois buckets: decidido pelo banco, conferido aqui contra a sessão e o id (nunca vem do cliente). */
export function caminhoDaFoto(userId: string, fotoId: string): string {
  return `${userId}/${fotoId}.jpg`
}

const TS_DO_BANCO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/

/** `timestamptz` do jsonb (`…123456+00:00`) → ISO 8601 em UTC (contrato §1.1). `null` se não for uma data. */
export function paraTs(valor: string): string | null {
  if (!TS_DO_BANCO.test(valor)) return null
  const data = new Date(valor)
  return Number.isNaN(data.getTime()) ? null : data.toISOString()
}

// O que cada função devolve no sucesso (campos a mais são ignorados: a saída do serviço é montada campo a campo).

export const respostaChecarChave = z.object({
  loja: z.string().max(200).nullish(),
  cidade: z.string().max(120).nullish(),
})

export const respostaEmitirUpload = z.object({
  id: z.uuid(),
  path: z.string().max(200),
  expira_em: z.string().max(40),
})

export const respostaReservarUpload = z.object({ path: z.string().max(200) })

export const respostaEnvio = z.object({
  id: z.int().positive(),
  pontos: z.int().nonnegative(),
  prazo_ate: z.string().max(40),
})
