/**
 * A barra do prazo de postagem na tela de Entregas (10/11, pedido da logística): o regulamento (9.2) dá 30 dias
 * corridos da confirmação da faixa (S-12: contados da liberação do brinde, com o endereço e o celular no perfil;
 * `confirmado_em`). Amarelo com 7 dias ou menos, vermelho com 3 ou menos, e "atrasada" depois
 * do prazo. Só nos estados que ainda dependem da logística (como o `atrasado` do banco).
 */
export const DIAS_DE_ALERTA = 7
export const DIAS_CRITICOS = 3

const DIA = 86_400_000
const ESTADOS_COM_PRAZO: ReadonlySet<string> = new Set(['solicitado', 'aprovado', 'separado'])

export type NivelDoPrazo = 'ok' | 'alerta' | 'critico' | 'atrasado'

export interface PrazoDaPostagem {
  /** Dias inteiros que faltam (o de hoje conta); negativo depois do prazo. */
  readonly restantes: number
  /** Quanto do prazo já passou, de 0 a 100. */
  readonly usado: number
  readonly nivel: NivelDoPrazo
}

export function prazoDaPostagem(
  status: string,
  confirmadoEm: string | null,
  prazoAte: string | null,
  agora: number,
): PrazoDaPostagem | null {
  if (!ESTADOS_COM_PRAZO.has(status) || prazoAte === null) return null
  const fim = Date.parse(prazoAte)
  if (!Number.isFinite(fim)) return null
  const lido = confirmadoEm === null ? Number.NaN : Date.parse(confirmadoEm)
  const inicio = Number.isFinite(lido) && lido < fim ? lido : fim - 30 * DIA
  const usado = Math.min(100, Math.max(0, Math.round(((agora - inicio) / (fim - inicio)) * 100)))
  if (agora > fim) return { restantes: -Math.ceil((agora - fim) / DIA), usado: 100, nivel: 'atrasado' }
  const restantes = Math.ceil((fim - agora) / DIA)
  const nivel = restantes <= DIAS_CRITICOS ? 'critico' : restantes <= DIAS_DE_ALERTA ? 'alerta' : 'ok'
  return { restantes, usado, nivel }
}

/** "faltam 12 dias", "falta 1 dia", "atrasada há 2 dias". */
export function textoDoPrazo(prazo: PrazoDaPostagem): string {
  if (prazo.nivel === 'atrasado') {
    const dias = Math.abs(prazo.restantes)
    return `atrasada há ${String(dias)} ${dias === 1 ? 'dia' : 'dias'}`
  }
  return prazo.restantes === 1 ? 'falta 1 dia' : `faltam ${String(prazo.restantes)} dias`
}
