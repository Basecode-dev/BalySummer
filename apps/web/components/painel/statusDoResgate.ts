import type { StatusDoResgate } from '@baly/core/resgate/esquemas'

/**
 * O selo de cada estado do resgate com as palavras e as cores do front do colega (`admin-resgates.html`): "Em
 * conferência" (alerta: espera o auditor), "Separada" e "Enviada" (info), "Entregue" (ok). Os estados que o mockup não
 * nomeia: `aprovado` (conferido pelo auditor) = "Endereço conferido", `cancelado` = "Cancelada" (o cancelamento é
 * definitivo; o mockup chamava de "Suspensa"). S-12 (regulamento vs3): `disponivel` = "Aguardando endereço e celular"
 * (neutro; concedido, sem um dos dois no perfil, ainda fora da logística) e `nao_entregue` = "Não entregue" (erro: 3
 * tentativas sem sucesso, encerrado sem reenvio, 9.11).
 */
export const SELO_DO_RESGATE: Readonly<Record<StatusDoResgate, { readonly rotulo: string; readonly classe: string }>> =
  {
    disponivel: { rotulo: 'Aguardando endereço e celular', classe: 'status--neutro' },
    aguardando_endereco: { rotulo: 'Aguardando endereço', classe: 'status--neutro' },
    solicitado: { rotulo: 'Em conferência', classe: 'status--alerta' },
    aprovado: { rotulo: 'Endereço conferido', classe: 'status--alerta' },
    separado: { rotulo: 'Separada', classe: 'status--info' },
    enviado: { rotulo: 'Enviada', classe: 'status--info' },
    entregue: { rotulo: 'Entregue', classe: 'status--ok' },
    nao_entregue: { rotulo: 'Não entregue', classe: 'status--erro' },
    cancelado: { rotulo: 'Cancelada', classe: 'status--erro' },
  }

/** O botão da linha na lista da logística (o próximo passo dela), como no mockup. */
export const ACAO_DO_RESGATE: Readonly<
  Record<StatusDoResgate, { readonly rotulo: string; readonly destaque: boolean }>
> = {
  disponivel: { rotulo: 'Ver', destaque: false },
  aguardando_endereco: { rotulo: 'Ver', destaque: false },
  solicitado: { rotulo: 'Ver', destaque: false },
  aprovado: { rotulo: 'Separar', destaque: true },
  separado: { rotulo: 'Enviar', destaque: true },
  enviado: { rotulo: 'Entregue', destaque: true },
  entregue: { rotulo: 'Ver', destaque: false },
  nao_entregue: { rotulo: 'Ver', destaque: false },
  cancelado: { rotulo: 'Ver', destaque: false },
}

/** O selo de um estado que a lista não conhece (ex.: um novo do banco): o próprio código, neutro, em vez de quebrar. */
export function seloDoResgate(status: string): { readonly rotulo: string; readonly classe: string } {
  return Object.hasOwn(SELO_DO_RESGATE, status)
    ? SELO_DO_RESGATE[status as StatusDoResgate]
    : { rotulo: status, classe: 'status--neutro' }
}

export function acaoDoResgate(status: string): { readonly rotulo: string; readonly destaque: boolean } {
  return Object.hasOwn(ACAO_DO_RESGATE, status)
    ? ACAO_DO_RESGATE[status as StatusDoResgate]
    : { rotulo: 'Ver', destaque: false }
}
