/**
 * Trava do front de aceite: só roda contra o projeto de desenvolvimento (`BalySummer`, D37). Antes de cada comando, o
 * servidor lê do arquivo de ambiente **só** o ref, a URL e o modo, confere com `@baly/core/config` e descarta o resto.
 * Nenhum valor nem o caminho do arquivo vão para a resposta. A CLI já recusa outros projetos nos atalhos de dev; esta
 * trava fica também no front.
 */
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { arquivoDeAmbiente, modoDoAmbiente, REF_DESENVOLVIMENTO } from '../../../packages/core/src/config/env.ts'
import type { FonteDeEnv } from '../../../packages/core/src/config/env.ts'

export type ConferenciaDoAlvo =
  | {
      readonly ok: true
      /** Caminho absoluto do arquivo de ambiente, só para a CLI filha (`BALY_ENV_FILE`). Nunca vai ao navegador. */
      readonly arquivo: string
    }
  | { readonly ok: false; readonly motivo: string }

const lerArquivo = (caminho: string): string => readFileSync(caminho, 'utf8')

export function conferirAlvo(
  raiz: string,
  fonte: FonteDeEnv = process.env,
  ler: (caminho: string) => string = lerArquivo,
): ConferenciaDoAlvo {
  let caminho: string
  try {
    caminho = arquivoDeAmbiente(raiz, fonte).caminho
  } catch {
    return { ok: false, motivo: 'BALY_ENV_FILE precisa ser um caminho absoluto. Nada foi executado.' }
  }

  let conteudo: string
  try {
    conteudo = ler(caminho)
  } catch {
    return {
      ok: false,
      motivo:
        'O arquivo de ambiente não foi encontrado (defina BALY_ENV_FILE antes do pnpm aceite). Nada foi executado.',
    }
  }

  // Só as três variáveis que a trava precisa; o resto do arquivo (segredos) nem é guardado.
  const { SUPABASE_PROJECT_REF: ref, SUPABASE_URL: url, BALY_MODO: modo } = parseEnv(conteudo)
  try {
    if (modoDoAmbiente({ BALY_MODO: modo }) !== 'ligado') {
      return { ok: false, motivo: 'O arquivo de ambiente está no modo local (pilha do CI). Nada foi executado.' }
    }
  } catch {
    return { ok: false, motivo: 'BALY_MODO inválido no arquivo de ambiente. Nada foi executado.' }
  }
  if (ref !== REF_DESENVOLVIMENTO || url !== `https://${REF_DESENVOLVIMENTO}.supabase.co`) {
    return {
      ok: false,
      motivo: 'O arquivo de ambiente não aponta para o projeto de desenvolvimento (BalySummer). Nada foi executado.',
    }
  }
  return { ok: true, arquivo: caminho }
}
