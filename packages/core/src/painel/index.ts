/**
 * Serviços do painel da gestão (frente M; S-08; CONTRATO-TELAS D1, D5–D7, U1–U3): `painel` (leitura e gestão),
 * `auditoriaListar` (gestão e leitura), `alertaVisto` (gestão, outra pessoa) e `configListar`/`configDefinir`
 * (gestão; pode cair) e `resumo` (12/11; os quatro papéis, visão completa ou da logística). Todos exigem `aal2`, TOTP
 * recente e sessão de no máximo 8 h, conferidos no banco. Os esquemas puros, para a tela, ficam em
 * `@baly/core/painel/esquemas`.
 */
export * from './esquemas.ts'
export {
  alertaVisto,
  auditoriaListar,
  configDefinir,
  configListar,
  ERROS_DO_ALERTA_VISTO,
  ERROS_DO_CONFIG_DEFINIR,
  painel,
} from './servicos.ts'
export { resumo } from './resumo.ts'
export { ATOR_DO_PAINEL, FUNCOES_SQL_DO_PAINEL } from './sql.ts'
