import type { StatusDoResgate } from '@baly/core/resgate/esquemas'

/**
 * O selo de cada estado do resgate com as palavras e as cores do front do colega (`admin-resgates.html`): "Aguardando
 * endereço" (neutro), "Endereço confirmado" (alerta: espera a logística), "Separada" e "Enviada" (info), "Entregue"
 * (ok). Os dois estados que o mockup não nomeia: `aprovado` (conferido pela logística) = "Endereço conferido", e
 * `cancelado` = "Cancelada" (o cancelamento é definitivo; o mockup chamava de "Suspensa").
 */
export const SELO_DO_RESGATE: Readonly<Record<StatusDoResgate, { readonly rotulo: string; readonly classe: string }>> =
  {
    aguardando_endereco: { rotulo: 'Aguardando endereço', classe: 'status--neutro' },
    solicitado: { rotulo: 'Endereço confirmado', classe: 'status--alerta' },
    aprovado: { rotulo: 'Endereço conferido', classe: 'status--alerta' },
    separado: { rotulo: 'Separada', classe: 'status--info' },
    enviado: { rotulo: 'Enviada', classe: 'status--info' },
    entregue: { rotulo: 'Entregue', classe: 'status--ok' },
    cancelado: { rotulo: 'Cancelada', classe: 'status--erro' },
  }

/** O botão da linha na lista da logística (o próximo passo dela), como no mockup. */
export const ACAO_DO_RESGATE: Readonly<
  Record<StatusDoResgate, { readonly rotulo: string; readonly destaque: boolean }>
> = {
  aguardando_endereco: { rotulo: 'Ver', destaque: false },
  solicitado: { rotulo: 'Conferir', destaque: true },
  aprovado: { rotulo: 'Separar', destaque: true },
  separado: { rotulo: 'Enviar', destaque: true },
  enviado: { rotulo: 'Entregue', destaque: true },
  entregue: { rotulo: 'Ver', destaque: false },
  cancelado: { rotulo: 'Ver', destaque: false },
}
