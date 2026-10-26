import { z } from 'zod'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { Resultado } from '../nucleo/erros.ts'
import { BUCKET_FOTOS, BUCKET_UPLOAD } from './armazem.ts'
import type { ArquivosDoBucket } from './armazem.ts'

/**
 * `job limpar-fotos` (P-061; skill `upload-foto-cupom` §6): apaga do Storage os arquivos que o **banco** lista e marca
 * no banco o que saiu. O job não procura arquivo nenhum por conta própria: a foto de um cupom enviado nunca entra na
 * lista, e o que não está nela não é tocado.
 *
 * - `storage_cleanup_candidates(p_limite)` (frente B; `service_role`, sem sessão): `[{bucket, path, motivo}]` (ou
 *   `{itens: […]}`, a convenção das listas da B), com motivo `original_processado` ou `original_vencido` (no bucket
 *   de entrada) ou `foto_orfa` (foto que nunca virou cupom);
 * - apaga pela **API do Storage** (nunca por SQL em `storage.objects`), em lotes de até {@link LOTE_DA_LIMPEZA}
 *   caminhos por bucket; se a chamada do lote falha, cada arquivo é tentado sozinho, e o que falhar fica de fora;
 * - `storage_cleanup_done(p_itens)` → `{ok, marcados}`, um por lote, só com o que saiu. Arquivo que já não existia
 *   conta como apagado (o Storage não acusa erro): o job pode rodar de novo sobre a mesma lista.
 *
 * Cada item é conferido de novo aqui (defesa em profundidade): só os dois buckets do cupom, caminho
 * `{uuid}/{uuid}.jpg` como o banco gera, motivo da lista fechada e `original_*` só no bucket de entrada. O que não
 * passa é contado em `ignorados` e não é apagado nem marcado. A saída tem só números: nenhum caminho, bucket ou URL,
 * e o registro de falha leva só o SQLSTATE.
 */

export const FUNCOES_SQL_DA_LIMPEZA = {
  candidatos: 'storage_cleanup_candidates',
  concluidos: 'storage_cleanup_done',
} as const

/** Caminhos por chamada ao Storage (e por marcação no banco). */
export const LOTE_DA_LIMPEZA = 20

export const MOTIVOS_DA_LIMPEZA = ['original_processado', 'original_vencido', 'foto_orfa'] as const
export type MotivoDaLimpeza = (typeof MOTIVOS_DA_LIMPEZA)[number]

const LIMITE_PADRAO = 100
const LIMITE_MAXIMO = 1000

/** O pedaço do Storage que o job usa (o `storage` do `dbAdmin` cabe aqui; os testes usam dublês). */
export interface StorageDaLimpeza {
  from(bucket: string): Pick<ArquivosDoBucket, 'remove'>
}

export interface DependenciasDaLimpezaDeFotos {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
  readonly storage: StorageDaLimpeza
  /** Registro de falha sem dado pessoal nem caminho (SQLSTATE, contagem). */
  readonly registrar?: (detalhe: string) => void
}

export interface ResultadoDaLimpezaDeFotos {
  readonly ensaio: boolean
  /** Itens válidos da lista do banco (depois de tirar os repetidos e os ignorados). */
  readonly encontrados: number
  readonly por_motivo: Readonly<Record<MotivoDaLimpeza, number>>
  /** Itens fora da regra: não foram apagados nem marcados. */
  readonly ignorados: number
  /** Removidos agora ou que já não existiam. */
  readonly apagados: number
  /** Não saíram do Storage (ficam para a próxima rodada, sem marca). */
  readonly falhas: number
  readonly marcados: number
  /** Saíram do Storage, mas o banco não confirmou a marca (a próxima rodada lista e marca de novo). */
  readonly nao_marcados: number
}

interface ItemDaLimpeza {
  readonly bucket: typeof BUCKET_UPLOAD | typeof BUCKET_FOTOS
  readonly path: string
  readonly motivo: MotivoDaLimpeza
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const CAMINHO = new RegExp(`^${UUID}/${UUID}\\.jpg$`)

// Campos a mais (um id, por exemplo) são descartados: só bucket, caminho e motivo seguem.
const item = z.object({
  bucket: z.enum([BUCKET_UPLOAD, BUCKET_FOTOS]),
  path: z.string().max(200).regex(CAMINHO),
  motivo: z.enum(MOTIVOS_DA_LIMPEZA),
})

// A lista é conferida item a item (um item estranho não derruba os outros), mas a forma do todo, não.
const lista = z.array(z.unknown()).max(LIMITE_MAXIMO)
const respostaCandidatos = z.union([lista, z.object({ itens: lista })])
const respostaConcluidos = z.object({ ok: z.literal(true), marcados: z.int().nonnegative() })

function lerItem(bruto: unknown): ItemDaLimpeza | null {
  const lido = item.safeParse(bruto)
  if (!lido.success) return null
  // Original só no bucket de entrada: no `cupons` ficam as fotos finais, inclusive as dos cupons enviados.
  if (lido.data.motivo !== 'foto_orfa' && lido.data.bucket !== BUCKET_UPLOAD) return null
  return lido.data
}

function limiteDoLote(limite: number | undefined): number {
  if (limite === undefined || !Number.isFinite(limite)) return LIMITE_PADRAO
  return Math.min(Math.max(Math.trunc(limite), 1), LIMITE_MAXIMO)
}

function emLotes<T>(itens: readonly T[], tamanho: number): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho))
  return lotes
}

/** Sem erro do Storage = os caminhos não existem mais (removidos agora ou antes). Nunca lança. */
async function remover(storage: StorageDaLimpeza, bucket: string, caminhos: string[]): Promise<boolean> {
  try {
    return (await storage.from(bucket).remove(caminhos)).error === null
  } catch {
    return false
  }
}

/** Apaga um lote de um bucket; se a chamada falhar, tenta cada arquivo sozinho. Devolve o que saiu. */
async function apagarLote(storage: StorageDaLimpeza, lote: readonly ItemDaLimpeza[]): Promise<ItemDaLimpeza[]> {
  const [primeiro] = lote
  if (primeiro === undefined) return []
  if (
    await remover(
      storage,
      primeiro.bucket,
      lote.map((i) => i.path),
    )
  )
    return [...lote]
  if (lote.length === 1) return []
  const apagados: ItemDaLimpeza[] = []
  for (const i of lote) if (await remover(storage, i.bucket, [i.path])) apagados.push(i)
  return apagados
}

const detalheDoBanco = (funcao: string, r: RespostaSql) => `${funcao}: sqlstate ${r.error?.code ?? '?'}`

/** Marca no banco o que saiu do Storage. Devolve quantos o banco confirmou (0 se falhou). */
async function marcar(deps: DependenciasDaLimpezaDeFotos, apagados: readonly ItemDaLimpeza[]): Promise<number> {
  const funcao = FUNCOES_SQL_DA_LIMPEZA.concluidos
  let r: RespostaSql
  try {
    r = await deps.rpc(funcao, { p_itens: apagados.map(({ bucket, path, motivo }) => ({ bucket, path, motivo })) })
  } catch (erro) {
    deps.registrar?.(`${funcao}: ${erro instanceof Error ? erro.name : 'desconhecido'}`)
    return 0
  }
  if (r.error !== null) {
    deps.registrar?.(detalheDoBanco(funcao, r))
    return 0
  }
  const lido = respostaConcluidos.safeParse(r.data)
  if (!lido.success) {
    deps.registrar?.(`${funcao}: resposta fora do formato`)
    return 0
  }
  return Math.min(lido.data.marcados, apagados.length)
}

/**
 * Uma rodada do job. `ensaiar`: só lista e conta por motivo (nada é apagado nem marcado). Falha da lista → nada é
 * apagado (`erro_interno`). Falha de um arquivo ou de uma marcação não para a rodada.
 */
export async function limparFotos(
  deps: DependenciasDaLimpezaDeFotos,
  opcoes: { readonly limite?: number; readonly ensaiar: boolean },
): Promise<Resultado<ResultadoDaLimpezaDeFotos>> {
  const limite = limiteDoLote(opcoes.limite)
  const funcao = FUNCOES_SQL_DA_LIMPEZA.candidatos
  let r: RespostaSql
  try {
    r = await deps.rpc(funcao, { p_limite: limite })
  } catch (erro) {
    deps.registrar?.(`${funcao}: ${erro instanceof Error ? erro.name : 'desconhecido'}`)
    return falha('erro_interno')
  }
  if (r.error !== null) {
    deps.registrar?.(detalheDoBanco(funcao, r))
    return falha('erro_interno')
  }
  const lido = respostaCandidatos.safeParse(r.data)
  if (!lido.success) {
    deps.registrar?.(`${funcao}: resposta fora do formato`)
    return falha('erro_interno')
  }
  const brutos = (Array.isArray(lido.data) ? lido.data : lido.data.itens).slice(0, limite)

  const vistos = new Set<string>()
  const itens: ItemDaLimpeza[] = []
  let ignorados = 0
  for (const bruto of brutos) {
    const i = lerItem(bruto)
    if (i === null) {
      ignorados++
      continue
    }
    const chave = `${i.bucket}/${i.path}`
    if (vistos.has(chave)) continue
    vistos.add(chave)
    itens.push(i)
  }
  const por_motivo = { original_processado: 0, original_vencido: 0, foto_orfa: 0 }
  for (const i of itens) por_motivo[i.motivo]++
  if (ignorados > 0) deps.registrar?.(`${funcao}: ${String(ignorados)} itens fora da regra`)

  const resumo = { encontrados: itens.length, por_motivo, ignorados }
  if (opcoes.ensaiar) {
    return ok({ ensaio: true, ...resumo, apagados: 0, falhas: 0, marcados: 0, nao_marcados: 0 })
  }

  let apagados = 0
  let marcados = 0
  for (const bucket of [BUCKET_UPLOAD, BUCKET_FOTOS]) {
    for (const lote of emLotes(
      itens.filter((i) => i.bucket === bucket),
      LOTE_DA_LIMPEZA,
    )) {
      const saiu = await apagarLote(deps.storage, lote)
      apagados += saiu.length
      if (saiu.length > 0) marcados += await marcar(deps, saiu)
    }
  }
  return ok({
    ensaio: false,
    ...resumo,
    apagados,
    falhas: itens.length - apagados,
    marcados,
    nao_marcados: apagados - marcados,
  })
}
