import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/**
 * AES-256-GCM com AAD e chave com versão (v2.0 LGPD-02; skill lgpd-dados-pessoais §2). Formato guardado no banco:
 * `vN:<iv>:<cifra>:<tag>` em base64, o mesmo do CHECK das colunas `*_enc`. O AAD amarra a cifra à linha
 * (`tabela.coluna:id`): a cifra copiada para outra linha não abre. Só no servidor; a chave nunca vai ao banco.
 */

const ALGORITMO = 'aes-256-gcm'
const BYTES_IV = 12
const BYTES_TAG = 16
const BASE64 = '[A-Za-z0-9+/]+={0,2}'
const FORMATO = new RegExp(`^(v[1-9][0-9]*):(${BASE64}):(${BASE64}):(${BASE64})$`)
const AAD = /^[a-z_]+\.[a-z_]+:[A-Za-z0-9_-]{1,64}$/

export type MotivoErroDeCifra = 'cifra_invalida' | 'chaveiro_invalido' | 'aad_invalido' | 'texto_vazio'

/** Erro com motivo fixo: nunca carrega a chave, o texto ou a cifra. */
export class ErroDeCifra extends Error {
  constructor(motivo: MotivoErroDeCifra = 'cifra_invalida') {
    super(motivo)
    this.name = 'ErroDeCifra'
  }
}

export interface Chaveiro {
  /** Versão usada para cifrar: a de maior número. As outras só decifram (rotação). */
  readonly atual: string
  readonly chaves: ReadonlyMap<string, Buffer>
}

/** Lê `v1:<base64>` ou, depois de uma rotação, `v1:<base64>,v2:<base64>` (o formato do `APP_ENCRYPTION_KEY`). */
export function lerChaveiro(texto: string): Chaveiro {
  const chaves = new Map<string, Buffer>()
  for (const entrada of texto.split(',')) {
    const partes = /^(v[1-9][0-9]*):([A-Za-z0-9+/]{43}=)$/.exec(entrada.trim())
    const versao = partes?.[1]
    const chave = partes?.[2] === undefined ? undefined : Buffer.from(partes[2], 'base64')
    if (versao === undefined || chave?.length !== 32 || chaves.has(versao)) throw new ErroDeCifra('chaveiro_invalido')
    chaves.set(versao, chave)
  }
  const [atual] = [...chaves.keys()].sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
  if (atual === undefined) throw new ErroDeCifra('chaveiro_invalido')
  return { atual, chaves }
}

export function selarAesGcm(chave: Buffer, iv: Buffer, dados: Buffer, aad: Buffer): { cifra: Buffer; tag: Buffer } {
  const cifrador = createCipheriv(ALGORITMO, chave, iv, { authTagLength: BYTES_TAG })
  cifrador.setAAD(aad)
  const cifra = Buffer.concat([cifrador.update(dados), cifrador.final()])
  return { cifra, tag: cifrador.getAuthTag() }
}

/** Lança `ErroDeCifra` se a tag não confere (cifra, AAD ou chave trocados). Tag sempre de 16 bytes. */
export function abrirAesGcm(chave: Buffer, iv: Buffer, cifra: Buffer, tag: Buffer, aad: Buffer): Buffer {
  if (iv.length !== BYTES_IV || tag.length !== BYTES_TAG) throw new ErroDeCifra()
  try {
    const decifrador = createDecipheriv(ALGORITMO, chave, iv, { authTagLength: BYTES_TAG })
    decifrador.setAAD(aad)
    decifrador.setAuthTag(tag)
    return Buffer.concat([decifrador.update(cifra), decifrador.final()])
  } catch {
    throw new ErroDeCifra()
  }
}

export function cifrar(chaveiro: Chaveiro, texto: string, aad: string): string {
  if (texto === '') throw new ErroDeCifra('texto_vazio')
  if (!AAD.test(aad)) throw new ErroDeCifra('aad_invalido')
  const chave = chaveiro.chaves.get(chaveiro.atual)
  if (chave === undefined) throw new ErroDeCifra('chaveiro_invalido')
  const iv = randomBytes(BYTES_IV)
  const { cifra, tag } = selarAesGcm(chave, iv, Buffer.from(texto, 'utf8'), Buffer.from(aad, 'utf8'))
  return [chaveiro.atual, iv.toString('base64'), cifra.toString('base64'), tag.toString('base64')].join(':')
}

export function decifrar(chaveiro: Chaveiro, valor: string, aad: string): string {
  if (!AAD.test(aad)) throw new ErroDeCifra('aad_invalido')
  const [, versao = '', iv = '', cifra = '', tag = ''] = FORMATO.exec(valor) ?? []
  const chave = chaveiro.chaves.get(versao)
  if (chave === undefined) throw new ErroDeCifra()
  const b64 = (texto: string) => Buffer.from(texto, 'base64')
  return abrirAesGcm(chave, b64(iv), b64(cifra), b64(tag), Buffer.from(aad, 'utf8')).toString('utf8')
}
