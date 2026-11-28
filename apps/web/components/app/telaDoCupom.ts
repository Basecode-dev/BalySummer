import type { StatusCupom } from '@baly/core/leituras/esquemas'

/**
 * O cupom do participante na tela (puro: serve ao servidor e ao cliente). A situação como o `app-historico.html` do
 * colega a mostra (o recusado aparece como "Recusado", sem o motivo) e o caminho da tela do cupom (S-23), aberta pelo
 * "Ver mais" do aviso de recusa no sino e da linha do cupom recusado no Histórico. A tela assina a URL da foto e conta
 * no limite: todo link para ela vai com `prefetch={false}`.
 */

export interface EstadoDoCupom {
  readonly rotulo: string
  readonly classe: string
}

export function estadoDoCupom(status: StatusCupom, corrigido: boolean): EstadoDoCupom {
  switch (status) {
    case 'em_analise':
      return { rotulo: 'Em análise', classe: 'status--analise' }
    case 'aprovado':
      return corrigido
        ? { rotulo: 'Validado com ajuste', classe: 'status--ok' }
        : { rotulo: 'Validado', classe: 'status--ok' }
    case 'reprovado':
      return { rotulo: 'Recusado', classe: 'status--erro' }
    case 'estornado':
      return { rotulo: 'Estornado', classe: 'status--erro' }
    case 'devolvido':
      return { rotulo: 'Devolvido para correção', classe: 'status--alerta' }
  }
}

/** `/app/historico/cupom/C-123`: só o protocolo vai na rota (nunca a chave). */
export function caminhoDaTelaDoCupom(protocolo: string): `/app/historico/cupom/${string}` {
  return `/app/historico/cupom/${protocolo}`
}
