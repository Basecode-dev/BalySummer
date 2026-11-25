/**
 * Serviços da moderação (frente M; S-06; CONTRATO-TELAS M1 a M13 e M16), todos do papel auditor (`aal2`, TOTP
 * recente e sessão de no máximo 8 h, conferidos no banco; auditor ou gestão, desde a gestao_audita). A tela e a CLI chamam:
 * `fila` ∥ `proximo` ou `abrir` → `ver` → `foto` (a cada exibição) → `ficha` (opcional) → `motivos` → `decidir` (ou
 * `devolver`, S-14; e `devolverRecusado`, só a gestão).
 *
 * `foto` precisa do Storage, que o adaptador entrega em `criarServicosDaModeracao`. Os esquemas puros, para a tela,
 * ficam em `@baly/core/moderacao/esquemas`.
 */
import type { Servico } from '../nucleo/servico.ts'
import { decidir, motivos } from './decisao.ts'
import { devolver, devolverRecusado } from './devolucao.ts'
import type { SaidaFoto } from './esquemas.ts'
import { abrir, fila, proximo } from './fila.ts'
import type { AssinadorDeFotos } from './fotos.ts'
import { criarFoto, ficha, ver } from './leitura.ts'
import type { ERROS_DA_FOTO } from './leitura.ts'

export * from './esquemas.ts'
export { decidir, ERROS_DO_DECIDIR, motivos } from './decisao.ts'
export { devolver, devolverRecusado, ERROS_DO_DEVOLVER, ERROS_DO_DEVOLVER_RECUSADO } from './devolucao.ts'
export { abrir, ERROS_DO_ABRIR, ERROS_DO_PROXIMO, fila, proximo } from './fila.ts'
export { criarAssinadorDeFotos, VALIDADE_DA_URL_DA_FOTO_S } from './fotos.ts'
export type { AssinadorDeFotos, StorageDeLeitura, UrlDeLeitura } from './fotos.ts'
export { criarFoto, cursorDoCupom, ERROS_DA_FICHA, ERROS_DA_FOTO, ERROS_DO_VER, ficha, ver } from './leitura.ts'
export { ATOR_DA_MODERACAO, FUNCOES_SQL_DA_MODERACAO } from './sql.ts'
export { ehSinal, gravidadeDoSinal, parametrosSeguros, textoDoSinal } from './textos.ts'

export interface ServicosDaModeracao {
  readonly fila: typeof fila
  readonly proximo: typeof proximo
  readonly abrir: typeof abrir
  readonly ver: typeof ver
  readonly foto: Servico<SaidaFoto, (typeof ERROS_DA_FOTO)[number]>
  readonly ficha: typeof ficha
  readonly motivos: typeof motivos
  readonly decidir: typeof decidir
  /** S-14: devolver ao participante para correção (o reservado; e, só a gestão, o já recusado). */
  readonly devolver: typeof devolver
  readonly devolverRecusado: typeof devolverRecusado
}

/** Os serviços da moderação, com o Storage do cliente secreto (só para assinar a URL de 60 s) dado pelo adaptador. */
export function criarServicosDaModeracao(extras: { readonly fotos: AssinadorDeFotos }): ServicosDaModeracao {
  return {
    fila,
    proximo,
    abrir,
    ver,
    foto: criarFoto(extras.fotos),
    ficha,
    motivos,
    decidir,
    devolver,
    devolverRecusado,
  }
}
