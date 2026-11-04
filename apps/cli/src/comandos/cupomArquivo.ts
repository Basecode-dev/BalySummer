/**
 * O papel do celular nos comandos `cupom` (frente U; S-03, K8): montar a foto sintética, ler o arquivo indicado e
 * fazer o PUT direto na `url_upload`. A URL é de uso único e carrega o token do Storage: nunca é impressa, nem em erro,
 * e só recebe o arquivo se for a rota de upload assinado do próprio projeto (nada de host vindo de fora).
 */
import { readFileSync, statSync } from 'node:fs'
import { fotoCupomSintetica } from '@baly/core/foto/sintetico'
import { ErroDeUso } from '../saida.ts'

/** Acima dos 3 MB do bucket de propósito: o ataque S03-A3 manda 5 MB e quem recusa tem de ser o Storage. */
export const MAX_BYTES_DO_ARQUIVO = 10 * 1024 * 1024

/** Tipos que a CLI aceita declarar no PUT (o bucket só aceita `image/jpeg`; os outros servem aos ataques). */
export const TIPOS_DE_ARQUIVO = ['image/jpeg', 'image/png', 'image/svg+xml', 'application/pdf', 'text/plain'] as const
export type TipoDeArquivo = (typeof TIPOS_DE_ARQUIVO)[number]

export function ehTipoDeArquivo(valor: string): valor is TipoDeArquivo {
  return (TIPOS_DE_ARQUIVO as readonly string[]).includes(valor)
}

const ITEM = /^([^=\s]{1,40})=(\d{1,3})$/

/**
 * `--item sku=qtd` (repetível) → itens do `cupom enviar`. Só a forma é conferida aqui: SKU e faixa da quantidade são
 * do esquema do serviço, que responde `entrada_invalida` como responderia à tela.
 */
export function lerItens(valores: readonly string[]): { sku: string; qtd: number }[] {
  return valores.map((valor) => {
    const partes = ITEM.exec(valor)
    if (partes === null) throw new ErroDeUso('Cada --item é sku=quantidade (ex.: --item trad_473=2).')
    return { sku: partes[1] ?? '', qtd: Number(partes[2]) }
  })
}

/**
 * Foto do cupom montada em bytes (metadados de todo tipo e lixo depois do EOI), com dimensões sorteadas: cada envio
 * tem um SHA-256 próprio, para a persona não ganhar o sinal `foto_repetida` só por usar o gerador.
 */
export function fotoSinteticaVariada(sorteio: () => number = Math.random): Uint8Array {
  const largura = 600 + Math.floor(sorteio() * 400)
  const altura = 1200 + Math.floor(sorteio() * 600)
  return fotoCupomSintetica({ largura, altura })
}

/** O arquivo indicado em `--arquivo`, até 10 MB. A mensagem de erro não repete o conteúdo. */
export function lerArquivoDaFoto(caminho: string): Uint8Array {
  let tamanho: number
  try {
    const info = statSync(caminho)
    if (!info.isFile()) throw new ErroDeUso('--arquivo precisa ser um arquivo.')
    tamanho = info.size
  } catch (erro) {
    if (erro instanceof ErroDeUso) throw erro
    throw new ErroDeUso('Não foi possível ler o arquivo de --arquivo.')
  }
  if (tamanho > MAX_BYTES_DO_ARQUIVO) throw new ErroDeUso('O arquivo de --arquivo passa de 10 MB.')
  return new Uint8Array(readFileSync(caminho))
}

export interface EnvioDoArquivo {
  readonly enviado: boolean
  /** Código HTTP do Storage; `null` se nem houve resposta (rede, tempo esgotado). */
  readonly status_http: number | null
  readonly bytes: number
}

export interface OpcoesDoEnvio {
  /** Origem do projeto (`SUPABASE_URL`): a única aceita para o PUT. */
  readonly origem: string
  /** Chave publicável, como o supabase-js do navegador manda. */
  readonly apikey: string
  readonly tipo?: TipoDeArquivo
  readonly buscar?: typeof fetch
}

const ROTA_DE_UPLOAD_ASSINADO = '/storage/v1/object/upload/sign/'
const TEMPO_DO_PUT_MS = 30_000

function conferirUrl(url: string, origem: string): void {
  let alvo: URL
  let projeto: URL
  try {
    alvo = new URL(url)
    projeto = new URL(origem)
  } catch {
    throw new ErroDeUso('A URL de upload devolvida não é válida: nada foi enviado.')
  }
  // A mesma origem do `SUPABASE_URL` (protocolo, host e porta): https no projeto, http só no Supabase local do CI.
  if (alvo.origin !== projeto.origin || !alvo.pathname.startsWith(ROTA_DE_UPLOAD_ASSINADO)) {
    throw new ErroDeUso('A URL de upload não é a do projeto: nada foi enviado.')
  }
}

/** PUT do arquivo na `url_upload`, como o `uploadToSignedUrl` do supabase-js faria no celular, sem `upsert`. */
export async function enviarArquivo(url: string, bytes: Uint8Array, opcoes: OpcoesDoEnvio): Promise<EnvioDoArquivo> {
  conferirUrl(url, opcoes.origem)
  const buscar = opcoes.buscar ?? fetch
  try {
    const resposta = await buscar(url, {
      method: 'PUT',
      body: bytes,
      headers: { 'content-type': opcoes.tipo ?? 'image/jpeg', 'x-upsert': 'false', apikey: opcoes.apikey },
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_DO_PUT_MS),
    })
    // O corpo é descartado: pode repetir o caminho do arquivo, que a CLI não mostra.
    await resposta.arrayBuffer().catch(() => undefined)
    return { enviado: resposta.ok, status_http: resposta.status, bytes: bytes.length }
  } catch {
    return { enviado: false, status_http: null, bytes: bytes.length }
  }
}
