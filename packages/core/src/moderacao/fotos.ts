import { BUCKET_FOTOS } from '../cupom/armazem.ts'

/**
 * URL de leitura da foto do cupom para o auditor (S-06 M5; L11): 60 s, no bucket privado `cupons`, pedida de novo a
 * cada exibição. O caminho vem do banco (`receipt_photo_view`, que registra a visão em `photo_views`) e a URL fica só
 * no objeto do serviço: nem o caminho nem a URL vão para log, erro ou saída da CLI.
 */
export const VALIDADE_DA_URL_DA_FOTO_S = 60

/** O pedaço do `storage` do supabase-js que a assinatura usa (o do `dbAdmin` cabe aqui; os testes usam dublês). */
export interface StorageDeLeitura {
  from(bucket: string): {
    createSignedUrl(caminho: string, segundos: number): Promise<{ data: { signedUrl: string } | null; error: unknown }>
  }
}

export interface AssinadorDeFotos {
  /** URL assinada de leitura por `VALIDADE_DA_URL_DA_FOTO_S`. `null` = Storage indisponível (nunca lança). */
  urlDeLeitura(caminho: string): Promise<string | null>
}

export function criarAssinadorDeFotos(storage: StorageDeLeitura): AssinadorDeFotos {
  return {
    async urlDeLeitura(caminho) {
      try {
        const { data, error } = await storage.from(BUCKET_FOTOS).createSignedUrl(caminho, VALIDADE_DA_URL_DA_FOTO_S)
        return error === null && data !== null && URL.canParse(data.signedUrl) ? data.signedUrl : null
      } catch {
        return null
      }
    },
  }
}
