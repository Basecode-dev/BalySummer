/**
 * Foto dos brindes no Storage (migração `brindes_especificacao`). O original chega pelo bucket **privado**
 * `premios-upload` (URL de upload assinada só para o administrador) e a versão tratada, sem metadados, vai para o bucket
 * **público** `premios`, lido pelo endpoint de objeto público (nenhuma política em `storage.objects`: listar e gravar,
 * só o servidor). O caminho `{id do prêmio}/{uuid}.jpg` nasce no banco (`issue_reward_upload`); aqui só se monta a URL
 * pública com o `SUPABASE_URL` do servidor, nunca com algo vindo do cliente. Puro: serve ao núcleo, às leituras e aos
 * testes.
 */

/** Entrada temporária (privada): o navegador do administrador faz o PUT aqui. */
export const BUCKET_PREMIOS_UPLOAD = 'premios-upload'
/** Versão final, pública, gravada só pelo `premios processarImagem`. */
export const BUCKET_PREMIOS = 'premios'

/** O mesmo formato do CHECK `reward_products_imagem_caminho`. */
export const REGEX_CAMINHO_DA_IMAGEM_DO_PREMIO =
  /^[1-9][0-9]{0,18}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/

const LOOPBACK = new Set(['127.0.0.1', 'localhost'])

/**
 * `https://<ref>.supabase.co/storage/v1/object/public/premios/{caminho}`; `null` com caminho fora do formato ou URL do
 * projeto que não seja HTTPS (HTTP só em loopback, a pilha local do CI). Cada foto nova tem um uuid novo: a URL nunca
 * muda de conteúdo (cache longo sem risco).
 */
export function urlPublicaDaImagemDoPremio(supabaseUrl: string, caminho: string | null | undefined): string | null {
  if (caminho === null || caminho === undefined || !REGEX_CAMINHO_DA_IMAGEM_DO_PREMIO.test(caminho)) return null
  let base: URL
  try {
    base = new URL(supabaseUrl)
  } catch {
    return null
  }
  const valida = base.protocol === 'https:' || (base.protocol === 'http:' && LOOPBACK.has(base.hostname))
  if (!valida || base.username !== '' || base.password !== '') return null
  return `${base.origin}/storage/v1/object/public/${BUCKET_PREMIOS}/${caminho}`
}
