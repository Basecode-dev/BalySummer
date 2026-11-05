import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import estilos from './painel.module.css'

/** A cor da pílula de cada status do resgate (o texto vem de `rotulosDaLogistica.estados`). */
export const CLASSE_DO_STATUS: Readonly<Record<StatusDoResgate, string | undefined>> = {
  disponivel: undefined,
  aguardando_endereco: undefined,
  solicitado: estilos.statusAnalise,
  aprovado: estilos.statusInfo,
  separado: estilos.statusInfo,
  enviado: estilos.statusInfo,
  entregue: estilos.statusOk,
  cancelado: estilos.statusErro,
}
