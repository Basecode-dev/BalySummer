/**
 * Serviços do envio de cupom em passos (frente U; S-03 e S-04; CONTRATO-TELAS K1 a K14), como a tela vai chamar:
 * `checarChave` → `pedirUpload` (`cupom url`) → PUT do arquivo na `url_upload` → `processarFoto` → `enviarCupom`; e
 * `reenviarCupom` pelo protocolo, só com foto nova; e `corrigirCupom` (S-14), o cupom devolvido para correção.
 *
 * `pedirUpload` e `processarFoto` precisam do Storage (e o primeiro, do HMAC do IP e do aparelho), que o adaptador
 * entrega em `criarServicosDoCupom`. Os esquemas puros, para a tela, ficam em `@baly/core/cupom/esquemas`.
 */
import type { Servico } from '../nucleo/servico.ts'
import type { ArmazemDeFotos } from './armazem.ts'
import { checarChave } from './checarChave.ts'
import { corrigirCupom, enviarCupom, reenviarCupom } from './envio.ts'
import type { SaidaPedirUpload, SaidaProcessarFoto } from './esquemas.ts'
import { criarProcessarFoto } from './processar.ts'
import type { CodigoDoProcessar } from './processar.ts'
import { criarPedirUpload } from './upload.ts'
import type { CodigoDoPedirUpload, HashesDoContexto } from './upload.ts'

export { BUCKET_FOTOS, BUCKET_UPLOAD, criarArmazemDeFotos } from './armazem.ts'
export type {
  ArmazemDeFotos,
  ArquivosDoBucket,
  DownloadDoOriginal,
  MetadadosDoOriginal,
  StorageDoSupabase,
} from './armazem.ts'
export { checarChave, ERROS_DA_CHAVE } from './checarChave.ts'
export {
  corrigirCupom,
  enviarCupom,
  ERROS_DA_CORRECAO,
  ERROS_DO_ENVIO,
  ERROS_DO_REENVIO,
  reenviarCupom,
} from './envio.ts'
export * from './esquemas.ts'
export { FUNCOES_SQL_DA_LIMPEZA, LOTE_DA_LIMPEZA, limparFotos, MOTIVOS_DA_LIMPEZA } from './limpeza.ts'
export type {
  DependenciasDaLimpezaDeFotos,
  MotivoDaLimpeza,
  ResultadoDaLimpezaDeFotos,
  StorageDaLimpeza,
} from './limpeza.ts'
export { criarProcessarFoto, ERROS_DO_PROCESSAR } from './processar.ts'
export type { CodigoDoProcessar, ExtrasDoProcessarFoto } from './processar.ts'
export { FUNCOES_SQL_DO_CUPOM } from './sql.ts'
export type { MotivoRecusaUpload } from './sql.ts'
export { criarPedirUpload, ERROS_DO_PEDIR_UPLOAD } from './upload.ts'
export type { CodigoDoPedirUpload, ExtrasDoPedirUpload, HashesDoContexto } from './upload.ts'
export { verCupom } from './ver.ts'

export interface ExtrasDoCupom {
  readonly fotos: ArmazemDeFotos
  readonly hashes: HashesDoContexto
}

export interface ServicosDoCupom {
  readonly checarChave: typeof checarChave
  readonly pedirUpload: Servico<SaidaPedirUpload, CodigoDoPedirUpload>
  readonly processarFoto: Servico<SaidaProcessarFoto, CodigoDoProcessar>
  readonly enviarCupom: typeof enviarCupom
  readonly reenviarCupom: typeof reenviarCupom
  /** S-14: o cupom devolvido para correção. */
  readonly corrigirCupom: typeof corrigirCupom
}

/** Os seis serviços do cupom, com o Storage do cliente secreto e o HMAC do contexto dados pelo adaptador. */
export function criarServicosDoCupom(extras: ExtrasDoCupom): ServicosDoCupom {
  return {
    checarChave,
    pedirUpload: criarPedirUpload(extras),
    processarFoto: criarProcessarFoto(extras),
    enviarCupom,
    reenviarCupom,
    corrigirCupom,
  }
}
