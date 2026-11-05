import { BUCKET_FOTOS, naoEncontrado } from '../cupom/armazem.ts'

/**
 * URL de leitura da foto do cupom para o auditor (S-06 M5; L11): 60 s, no bucket privado `cupons`, pedida de novo a
 * cada exibição. O caminho vem do banco (`receipt_photo_path`) e a URL fica só no objeto do serviço: nem o caminho nem
 * a URL vão para log, erro ou saída da CLI. A vista só é gravada (`receipt_photo_view`) depois da assinatura (P-171).
 */
export const VALIDADE_DA_URL_DA_FOTO_S = 60

/** O pedaço do `storage` do supabase-js que a assinatura usa (o do `dbAdmin` cabe aqui; os testes usam dublês). */
export interface StorageDeLeitura {
  from(bucket: string): {
    createSignedUrl(caminho: string, segundos: number): Promise<{ data: { signedUrl: string } | null; error: unknown }>
  }
}

/**
 * Resultado da assinatura. `ausente`: o Storage respondeu que o arquivo não existe no bucket (não adianta tentar de
 * novo); `indisponivel`: qualquer outra falha (Storage fora, rede, resposta estranha), passageira.
 */
export type UrlDeLeitura =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly motivo: 'ausente' | 'indisponivel' }

export interface AssinadorDeFotos {
  /** URL assinada de leitura por `VALIDADE_DA_URL_DA_FOTO_S`. Nunca lança. */
  urlDeLeitura(caminho: string): Promise<UrlDeLeitura>
}

export function criarAssinadorDeFotos(storage: StorageDeLeitura): AssinadorDeFotos {
  return {
    async urlDeLeitura(caminho) {
      try {
        const { data, error } = await storage.from(BUCKET_FOTOS).createSignedUrl(caminho, VALIDADE_DA_URL_DA_FOTO_S)
        if (error !== null) return { ok: false, motivo: naoEncontrado(error) ? 'ausente' : 'indisponivel' }
        return data !== null && URL.canParse(data.signedUrl)
          ? { ok: true, url: data.signedUrl }
          : { ok: false, motivo: 'indisponivel' }
      } catch {
        return { ok: false, motivo: 'indisponivel' }
      }
    },
  }
}
