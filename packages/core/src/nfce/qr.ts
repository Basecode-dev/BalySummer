// Leitura do texto do QR da NFC-e, NO APARELHO (e na CLI, que faz o papel dele). TypeScript puro, sem API do Node e
// sem rede. Só a chave segue para o serviço: versão e ambiente servem só para decidir aqui, e a URL, o host e os
// outros parâmetros (cDest, idDest…) são descartados. A URL do QR nunca é aberta (SSRF) e qualquer host vale, porque
// o QR pode ser forjado e só a chave interessa (DECISOES-DIA-0 §4, S3).
import { normalizarChave, REGEX_CHAVE } from './chave.ts'

export type VersaoQr = 1 | 2 | 3

export type ErroQr = 'qr_nao_reconhecido' | 'qr_homologacao'

/**
 * Compatível com o `LeituraQr` provisório do front (`{ ok: true, chave }`): o `lerChaveDoQr` da tela pode devolver o
 * resultado do `lerQr` como está. `ambiente` é sempre 1 (produção) no sucesso: o 2 (homologação) é recusado.
 */
export type LeituraQr = { ok: true; chave: string; versao: VersaoQr; ambiente: 1 } | { ok: false; erro: ErroQr }

/** QR de NFC-e tem algumas centenas de caracteres, mesmo em contingência (v3 com assinatura). */
export const TAMANHO_MAXIMO_QR = 1024

const NAO_RECONHECIDO = { ok: false, erro: 'qr_nao_reconhecido' } as const satisfies LeituraQr
const HOMOLOGACAO = { ok: false, erro: 'qr_homologacao' } as const satisfies LeituraQr

/** O único valor de um parâmetro de 1º nível; ausente ou repetido → `undefined`. */
function unico(parametros: URLSearchParams, nome: string): string | undefined {
  const valores = parametros.getAll(nome)
  return valores.length === 1 ? valores[0] : undefined
}

/**
 * v1: `?chNFe=<chave>&…&tpAmb=<1|2>&…`; v2: `?p=<chave>|2|<amb>|…`; v3: `?p=<chave>|3|<amb>` e, em contingência,
 * `?p=<chave>|3|<amb>|<dia>|<valor>|<tp_idDest>|<idDest>|<assinatura>`. Só parâmetros de 1º nível
 * (`URLSearchParams`): nunca procura `p=` no texto, no caminho, no fragmento ou dentro de outro parâmetro.
 */
function extrair(parametros: URLSearchParams): { bruta: string; versao: VersaoQr; ambiente: string } | null {
  const temV1 = parametros.has('chNFe')
  const temP = parametros.has('p')
  if (temV1 === temP) return null // nenhum dos dois, ou os dois juntos
  if (temV1) {
    const bruta = unico(parametros, 'chNFe')
    const ambiente = unico(parametros, 'tpAmb')
    return bruta === undefined || ambiente === undefined ? null : { bruta, versao: 1, ambiente }
  }
  const p = unico(parametros, 'p')
  if (p === undefined) return null
  const [bruta, versao, ambiente] = p.split('|')
  if (bruta === undefined || ambiente === undefined) return null
  if (versao === '2') return { bruta, versao: 2, ambiente }
  if (versao === '3') return { bruta, versao: 3, ambiente }
  return null
}

/**
 * Texto do QR → `{ chave, versao, ambiente }`. `qr_nao_reconhecido` para o que não é QR de NFC-e (não é URL http(s),
 * parâmetro ausente ou repetido, versão ou ambiente desconhecidos, chave fora do formato ou de outro modelo que não o
 * 65); `qr_homologacao` para o
 * ambiente 2. O DV e as demais regras da chave são do `validarChave` e do serviço.
 */
export function lerQr(texto: string): LeituraQr {
  if (typeof texto !== 'string' || texto.length > TAMANHO_MAXIMO_QR) return NAO_RECONHECIDO
  let url: URL
  try {
    url = new URL(texto.trim())
  } catch {
    return NAO_RECONHECIDO
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return NAO_RECONHECIDO
  const extraido = extrair(url.searchParams)
  if (extraido === null) return NAO_RECONHECIDO
  const chave = normalizarChave(extraido.bruta)
  // O QR é só da NFC-e (modelo 65): a NF-e (55) não tem QR e é digitada (ou lida do código de barras do DANFE).
  if (!REGEX_CHAVE.test(chave) || chave.slice(20, 22) !== '65') return NAO_RECONHECIDO
  if (extraido.ambiente === '2') return HOMOLOGACAO
  if (extraido.ambiente !== '1') return NAO_RECONHECIDO
  return { ok: true, chave, versao: extraido.versao, ambiente: 1 }
}
