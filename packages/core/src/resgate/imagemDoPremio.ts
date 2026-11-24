import { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import { BUCKET_PREMIOS, BUCKET_PREMIOS_UPLOAD, REGEX_CAMINHO_DA_IMAGEM_DO_PREMIO } from '../db/imagensPublicas.ts'
import { tratarFoto } from '../foto/index.ts'
import type { MotivoFoto } from '../foto/index.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Falha } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { ChamadorSql, Papel, Servico } from '../nucleo/servico.ts'
import {
  entradaId,
  entradaPedirUploadImagem,
  entradaProcessarImagem,
  PREMIO_FOTO_LADO_MAXIMO,
  PREMIO_FOTO_MAX_BYTES,
  saidaPedirUploadImagem,
  saidaProcessarImagem,
  saidaRemoverImagem,
} from './esquemas.ts'
import type { SaidaPedirUploadImagem, SaidaProcessarImagem, SaidaRemoverImagem } from './esquemas.ts'

/**
 * Foto do brinde (migração `brindes_especificacao`), como a foto do cupom (S1: **o servidor não decodifica imagem**):
 *
 * 1. `premios imagem url`: o banco (`issue_reward_upload`, só o administrador) gera o id e o caminho
 *    `{id do prêmio}/{uuid}.jpg`, aplica o limite (30 por hora) e a validade; o serviço só assina a URL de upload desse
 *    caminho no bucket **privado** `premios-upload`, sem `upsert`. O navegador comprime (JPEG, lado ≤ 1.600 px) e faz
 *    o PUT direto, sem cookie.
 * 2. `premios imagem processar`: reserva (`claim_reward_upload`, uma vez só, de quem emitiu), baixa o original e trata
 *    em TypeScript puro (`tratarFoto`: assinatura, dimensões pelo SOF, metadados fora, 1 MB, 1.600 px), grava a versão
 *    final no bucket **público** `premios` (sem `upsert`, cache longo: o caminho nunca muda de conteúdo) e registra
 *    (`set_reward_image`, com alerta à gestão). Recusa do tratamento → `reject_reward_upload`. A foto anterior e o
 *    original saem do Storage (melhor esforço).
 * 3. `premios imagem remover`: tira a foto (`remove_reward_image`) e apaga o arquivo do bucket público.
 *
 * Papel exigido pelo pipeline: auditor (aal2, TOTP, sessão ≤ 8 h); a marca de administrador é conferida no banco
 * (`private.eh_adm`; sem ela, `sem_permissao`). Nada de caminho, hash ou dimensão vem do cliente.
 */

/** O pedaço do `storage` do supabase-js usado aqui (o do `dbAdmin` cabe; os testes usam dublês). */
export interface ArquivosDoBucketDePremios {
  createSignedUploadUrl(
    caminho: string,
    opcoes?: { upsert: boolean },
  ): Promise<{ data: { signedUrl: string } | null; error: unknown }>
  download(caminho: string): PromiseLike<{ data: Blob | null; error: unknown }>
  upload(
    caminho: string,
    corpo: Uint8Array,
    opcoes: { contentType: string; upsert: boolean; cacheControl: string },
  ): Promise<{ data: unknown; error: unknown }>
  remove(caminhos: string[]): Promise<{ data: unknown; error: unknown }>
}

export interface StorageDosPremios {
  from(bucket: string): ArquivosDoBucketDePremios
}

export type DownloadDaImagem =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly motivo: 'ausente' | 'grande' | 'indisponivel' }

/** Nada aqui lança: toda falha vira `null`, `false` ou um motivo (o serviço sempre consegue registrar a recusa). */
export interface ArmazemDeImagensDoPremio {
  /** URL de upload de uso único no `premios-upload`, sem `upsert`. `null` = Storage indisponível. */
  urlDeUpload(caminho: string): Promise<string | null>
  baixarOriginal(caminho: string, maxBytes: number): Promise<DownloadDaImagem>
  /** Grava no `premios` (público), sem `upsert`. */
  gravarFinal(caminho: string, bytes: Uint8Array): Promise<boolean>
  apagarFinal(caminho: string): Promise<boolean>
  apagarOriginal(caminho: string): Promise<boolean>
}

/** O Storage responde "não encontrado" de mais de um jeito (HTTP 404, `statusCode` "404" ou `NoSuchKey`). */
function naoEncontrado(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false
  return (
    ('status' in erro && erro.status === 404) ||
    ('statusCode' in erro && erro.statusCode === '404') ||
    ('code' in erro && erro.code === 'NoSuchKey')
  )
}

async function semExcecao<T>(acao: () => Promise<T>, seFalhar: T): Promise<T> {
  try {
    return await acao()
  } catch {
    return seFalhar
  }
}

/** Um ano: cada foto tem caminho próprio (uuid novo), então o conteúdo de uma URL nunca muda. */
const CACHE_DA_FOTO = '31536000'

export function criarArmazemDeImagensDoPremio(storage: StorageDosPremios): ArmazemDeImagensDoPremio {
  const entrada = () => storage.from(BUCKET_PREMIOS_UPLOAD)
  const publico = () => storage.from(BUCKET_PREMIOS)
  return {
    urlDeUpload: (caminho) =>
      semExcecao(async () => {
        const { data, error } = await entrada().createSignedUploadUrl(caminho, { upsert: false })
        return error === null && data !== null && URL.canParse(data.signedUrl) ? data.signedUrl : null
      }, null),

    baixarOriginal: (caminho, maxBytes) =>
      semExcecao<DownloadDaImagem>(
        async () => {
          const { data, error } = await entrada().download(caminho)
          if (error !== null || data === null) {
            return { ok: false, motivo: naoEncontrado(error) ? 'ausente' : 'indisponivel' }
          }
          // O bucket já limita a 1 MB; o tamanho é conferido de novo antes de copiar.
          if (data.size > maxBytes) return { ok: false, motivo: 'grande' }
          const bytes = new Uint8Array(await data.arrayBuffer())
          return bytes.length > maxBytes ? { ok: false, motivo: 'grande' } : { ok: true, bytes }
        },
        { ok: false, motivo: 'indisponivel' },
      ),

    gravarFinal: (caminho, bytes) =>
      semExcecao(async () => {
        const { error } = await publico().upload(caminho, bytes, {
          contentType: 'image/jpeg',
          upsert: false,
          cacheControl: CACHE_DA_FOTO,
        })
        return error === null
      }, false),

    apagarFinal: (caminho) => semExcecao(async () => (await publico().remove([caminho])).error === null, false),
    apagarOriginal: (caminho) => semExcecao(async () => (await entrada().remove([caminho])).error === null, false),
  }
}

// ── Serviços ───────────────────────────────────────────────────────────────────────────────────────────────────

/** O auditor administrador (marca `admin_roles.adm`) ou a gestão (24/11); o banco confere em `private.eh_adm`. */
const ADMINISTRADOR: readonly [Papel, ...Papel[]] = ['auditor', 'gestao']

const caminhoDaImagem = (premioId: number, uploadId: string) => `${String(premioId)}/${uploadId}.jpg`

const respostaEmitir = z.object({
  ok: z.literal(true),
  id: z.uuid(),
  path: z.string().max(80),
  expira_em: z.string().max(40),
})
const respostaReservar = z.object({ ok: z.literal(true), path: z.string().max(80), premio_id: z.int().positive() })
const respostaRegistrar = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  anterior: z.string().max(80).nullable(),
})
const respostaRemover = respostaRegistrar

export const ERROS_DO_PEDIR_IMAGEM = ['premio_indisponivel', 'limite_uploads'] as const satisfies readonly CodigoErro[]
export type CodigoDoPedirImagem = (typeof ERROS_DO_PEDIR_IMAGEM)[number]

export const ERROS_DO_PROCESSAR_IMAGEM = [
  'foto_tipo_invalido',
  'foto_grande',
  'foto_corrompida',
  'upload_expirado',
  'foto_ja_processada',
  'foto_invalida',
  'premio_indisponivel',
] as const satisfies readonly CodigoErro[]
export type CodigoDoProcessarImagem = (typeof ERROS_DO_PROCESSAR_IMAGEM)[number]
type ErroDoProcessar = CodigoDoProcessarImagem | 'servico_pausado' | 'erro_interno'

export const ERROS_DO_REMOVER_IMAGEM = ['premio_indisponivel'] as const satisfies readonly CodigoErro[]
export type CodigoDoRemoverImagem = (typeof ERROS_DO_REMOVER_IMAGEM)[number]

type MotivoDaRecusa = MotivoFoto | 'storage_unavailable' | 'erro_interno'

export interface ServicosDaImagemDoPremio {
  readonly pedirUploadImagem: Servico<SaidaPedirUploadImagem, CodigoDoPedirImagem>
  readonly processarImagem: Servico<SaidaProcessarImagem, CodigoDoProcessarImagem>
  readonly removerImagem: Servico<SaidaRemoverImagem, CodigoDoRemoverImagem>
}

export interface ExtrasDaImagemDoPremio {
  readonly imagens: ArmazemDeImagensDoPremio
}

export function criarServicosDaImagemDoPremio({ imagens }: ExtrasDaImagemDoPremio): ServicosDaImagemDoPremio {
  /**
   * Marca o upload reservado como recusado (motivo da lista fechada) e apaga o original. Melhor esforço: se o próprio
   * registro falhar, o administrador recebe o mesmo código.
   */
  async function recusar(
    sql: ChamadorSql,
    uploadId: string,
    caminho: string | null,
    motivo: MotivoDaRecusa,
    erro: ErroDoProcessar,
  ): Promise<Falha<ErroDoProcessar>> {
    try {
      await sql.chamar('reject_reward_upload', { p_upload_id: uploadId, p_motivo: motivo })
    } catch {
      // o código devolvido não muda
    }
    if (caminho !== null) await imagens.apagarOriginal(caminho)
    return falha(erro)
  }

  const pedirUploadImagem = servico({
    nome: 'premios.pedirUploadImagem',
    entrada: entradaPedirUploadImagem,
    saida: saidaPedirUploadImagem,
    erros: ERROS_DO_PEDIR_IMAGEM,
    papeis: ADMINISTRADOR,
    registrarAcesso: 'premios.pedirUploadImagem',
    executar: async ({ id }, { sql }) => {
      const emitido = await sql.chamar(
        'issue_reward_upload',
        { p_id: id },
        { sobrescrita: { rate_limited: 'limite_uploads' } },
      )
      if (!emitido.ok) return emitido
      const lido = respostaEmitir.safeParse(emitido.dados)
      if (!lido.success) return falha('erro_interno')
      const { id: uploadId, path, expira_em } = lido.data
      const expira = paraTs(expira_em)
      // O caminho é do banco, mas só serve se for o do prêmio pedido, com o id devolvido.
      if (path !== caminhoDaImagem(id, uploadId) || expira === null) return falha('erro_interno')
      const url = await imagens.urlDeUpload(path)
      if (url === null) return falha('servico_pausado')
      return ok<SaidaPedirUploadImagem>({
        upload_id: uploadId,
        url_upload: url,
        max_bytes: PREMIO_FOTO_MAX_BYTES,
        lado_maximo: PREMIO_FOTO_LADO_MAXIMO,
        tipo: 'image/jpeg',
        expira_em: expira,
      })
    },
  })

  const processarImagem = servico({
    nome: 'premios.processarImagem',
    entrada: entradaProcessarImagem,
    saida: saidaProcessarImagem,
    erros: ERROS_DO_PROCESSAR_IMAGEM,
    papeis: ADMINISTRADOR,
    registrarAcesso: 'premios.processarImagem',
    executar: async ({ upload_id }, ajuda) => {
      const { sql } = ajuda
      const reservado = await sql.chamar('claim_reward_upload', { p_upload_id: upload_id })
      if (!reservado.ok) return reservado
      const lido = respostaReservar.safeParse(reservado.dados)
      // Caminho fora do formato: nada é lido nem gravado, e o upload reservado é encerrado.
      if (!lido.success || lido.data.path !== caminhoDaImagem(lido.data.premio_id, upload_id)) {
        return recusar(sql, upload_id, null, 'erro_interno', 'erro_interno')
      }
      const caminho = lido.data.path

      const baixado = await imagens.baixarOriginal(caminho, PREMIO_FOTO_MAX_BYTES)
      if (!baixado.ok) {
        if (baixado.motivo === 'grande') return recusar(sql, upload_id, caminho, 'photo_too_big', 'foto_grande')
        if (baixado.motivo === 'ausente') {
          return recusar(sql, upload_id, caminho, 'photo_unprocessable', 'foto_corrompida')
        }
        return recusar(sql, upload_id, caminho, 'storage_unavailable', 'servico_pausado')
      }

      const tratada = tratarFoto(baixado.bytes, { maxBytes: PREMIO_FOTO_MAX_BYTES, ladoMax: PREMIO_FOTO_LADO_MAXIMO })
      if (!tratada.ok) return recusar(sql, upload_id, caminho, tratada.motivo, tratada.erro)
      const foto = tratada.dados

      if (!(await imagens.gravarFinal(caminho, foto.bytes))) {
        return recusar(sql, upload_id, caminho, 'storage_unavailable', 'servico_pausado')
      }
      const registro = await sql.chamar('set_reward_image', {
        p_upload_id: upload_id,
        p_bytes: foto.bytesFinal,
        p_largura: foto.largura,
        p_altura: foto.altura,
        p_sha256: foto.sha256Final,
      })
      if (!registro.ok) {
        await imagens.apagarFinal(caminho)
        return registro
      }
      const registrado = respostaRegistrar.safeParse(registro.dados)
      if (!registrado.success) return falha('erro_interno')
      // A foto anterior sai do bucket público; o original já foi tratado. Melhor esforço (nada disso desfaz o registro).
      const anterior = registrado.data.anterior
      if (anterior !== null && anterior !== caminho && REGEX_CAMINHO_DA_IMAGEM_DO_PREMIO.test(anterior)) {
        await imagens.apagarFinal(anterior)
      }
      await imagens.apagarOriginal(caminho)
      return ok<SaidaProcessarImagem>({
        id: registrado.data.id,
        imagem_url: ajuda.urlDaImagemDoPremio(caminho),
        bytes_final: foto.bytesFinal,
        metadados_removidos: true,
      })
    },
  })

  const removerImagem = servico({
    nome: 'premios.removerImagem',
    entrada: entradaId,
    saida: saidaRemoverImagem,
    erros: ERROS_DO_REMOVER_IMAGEM,
    papeis: ADMINISTRADOR,
    registrarAcesso: 'premios.removerImagem',
    executar: async ({ id }, { sql }) => {
      const r = await sql.chamar('remove_reward_image', { p_id: id })
      if (!r.ok) return r
      const lido = respostaRemover.safeParse(r.dados)
      if (!lido.success) return falha('erro_interno')
      const anterior = lido.data.anterior
      if (anterior !== null && REGEX_CAMINHO_DA_IMAGEM_DO_PREMIO.test(anterior)) await imagens.apagarFinal(anterior)
      return ok<SaidaRemoverImagem>({ id: lido.data.id, removida: anterior !== null })
    },
  })

  return { pedirUploadImagem, processarImagem, removerImagem }
}
