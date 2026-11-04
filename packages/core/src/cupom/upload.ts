import { FOTO_MAX_BYTES } from '../foto/index.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import type { IpConfiavel } from '../nucleo/ip.ts'
import { servico } from '../nucleo/servico.ts'
import type { Servico } from '../nucleo/servico.ts'
import type { ArmazemDeFotos } from './armazem.ts'
import { entradaPedirUpload, saidaPedirUpload } from './esquemas.ts'
import type { SaidaPedirUpload } from './esquemas.ts'
import { caminhoDaFoto, FUNCOES_SQL_DO_CUPOM, paraTs, respostaEmitirUpload } from './sql.ts'

/**
 * HMAC (64 hex) do IP e do aparelho, com a mesma chave e a mesma derivação do registro de acesso (`SIGNALS_HMAC_KEY`,
 * frente A). O banco guarda só isto em `uploads_emitidos`, e daí copia para a foto e o cupom (sinal
 * `aparelho_compartilhado`, limite de 60 uploads por hora por IP).
 */
export interface HashesDoContexto {
  ip(ip: IpConfiavel): string
  aparelho(aparelho: string): string
}

export interface ExtrasDoPedirUpload {
  readonly fotos: ArmazemDeFotos
  readonly hashes: HashesDoContexto
}

/** K7. */
export const ERROS_DO_PEDIR_UPLOAD = ['limite_uploads', 'cadastro_encerrado'] as const satisfies readonly CodigoErro[]
export type CodigoDoPedirUpload = (typeof ERROS_DO_PEDIR_UPLOAD)[number]

/**
 * `cupom url` (K7): o único Turnstile do cupom (`cupom_url`). A `issue_upload` gera no banco o id e o caminho
 * `{uid}/{id}.jpg`, aplica os limites (20 por hora por participante, 60 por IP, recusa devolvida → `limite_uploads`)
 * e grava `expira_em` (5 min, que é quem vale: o token do Storage dura 2 h). O serviço só assina a URL de upload desse
 * caminho no `cupons-upload`, sem `upsert`. Depois do fim do cadastro (S-09, regulamento 12.6), só recebe URL quem
 * tem cupom para reenviar (4.3); os outros, `cadastro_encerrado` (devolvido pelo banco).
 */
export function criarPedirUpload({
  fotos,
  hashes,
}: ExtrasDoPedirUpload): Servico<SaidaPedirUpload, CodigoDoPedirUpload> {
  return servico({
    nome: 'cupom.url',
    entrada: entradaPedirUpload,
    saida: saidaPedirUpload,
    erros: ERROS_DO_PEDIR_UPLOAD,
    turnstile: 'cupom_url',
    registrarAcesso: 'cupom.url',
    executar: async (_dados, { sessao, ctx, sql }) => {
      const emitido = await sql.chamar(
        FUNCOES_SQL_DO_CUPOM.emitirUpload,
        {
          p_ip_hash: hashes.ip(ctx.ip),
          p_device_hash: ctx.aparelho === null ? null : hashes.aparelho(ctx.aparelho),
        },
        { sobrescrita: { rate_limited: 'limite_uploads' } },
      )
      if (!emitido.ok) return emitido

      const lido = respostaEmitirUpload.safeParse(emitido.dados)
      if (!lido.success) return falha('erro_interno')
      const { id, path, expira_em } = lido.data
      const expira = paraTs(expira_em)
      // O caminho é do banco, mas só serve se for o da pasta de quem pediu, com o id devolvido.
      if (path !== caminhoDaFoto(sessao.user_id, id) || expira === null) return falha('erro_interno')

      const url = await fotos.urlDeUpload(path)
      if (url === null) return falha('servico_pausado')
      return ok<SaidaPedirUpload>({
        foto_id: id,
        url_upload: url,
        max_bytes: FOTO_MAX_BYTES,
        tipo: 'image/jpeg',
        expira_em: expira,
      })
    },
  })
}
