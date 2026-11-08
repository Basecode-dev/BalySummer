/**
 * As recompensas (brindes por faixa, S-09) com as palavras do front do colega: o selo de cada estado, as 5 etapas da
 * linha do tempo ("Desbloqueada → Endereço confirmado → Separada → Enviada → Entregue") e a arte de cada faixa quando o
 * administrador ainda não subiu a foto. Puro: serve ao servidor, ao cliente e aos testes.
 *
 * O sistema tem 8 estados (com `disponivel`, do regulamento novo: o brinde espera o participante confirmar o resgate); o mockup,
 * 5 etapas: `solicitado` (endereço recebido) e `aprovado` (conferido pela
 * logística) contam como "Endereço confirmado"; `cancelado` vira um selo neutro "Cancelada".
 */

export type ClasseDoStatus = 'status--ok' | 'status--info' | 'status--neutro' | 'status--analise' | 'status--erro'

export interface SeloDaRecompensa {
  readonly rotulo: string
  readonly classe: ClasseDoStatus
}

const SELOS: Readonly<Record<string, SeloDaRecompensa>> = {
  disponivel: { rotulo: 'Desbloqueada', classe: 'status--ok' },
  aguardando_endereco: { rotulo: 'Desbloqueada', classe: 'status--ok' },
  solicitado: { rotulo: 'Endereço confirmado', classe: 'status--info' },
  aprovado: { rotulo: 'Endereço confirmado', classe: 'status--info' },
  separado: { rotulo: 'Separada', classe: 'status--info' },
  enviado: { rotulo: 'Enviada', classe: 'status--info' },
  entregue: { rotulo: 'Entregue', classe: 'status--ok' },
  cancelado: { rotulo: 'Cancelada', classe: 'status--neutro' },
}

/** O selo do card (Recompensas, Histórico): estado do brinde concedido; sem brinde, pela faixa. */
export function seloDaRecompensa(status: string | null, atingida: boolean): SeloDaRecompensa {
  if (status !== null) return SELOS[status] ?? { rotulo: status, classe: 'status--neutro' }
  return atingida ? { rotulo: 'Desbloqueada', classe: 'status--ok' } : { rotulo: 'Bloqueada', classe: 'status--neutro' }
}

/**
 * O brinde espera o participante: 'disponivel' (regulamento novo: selecionar e confirmar o resgate) ou, no banco de
 * antes, 'aguardando_endereco'. É quando aparece "Confirmar entrega".
 */
export function esperaConfirmacao(status: string | null | undefined): boolean {
  return status === 'disponivel' || status === 'aguardando_endereco'
}

/** O título da atividade recente, como no mockup ("Recompensa desbloqueada", "Recompensa enviada"…). */
export function tituloDaAtividadeDoBrinde(status: string): string {
  switch (status) {
    case 'disponivel':
    case 'aguardando_endereco':
      return 'Recompensa desbloqueada'
    case 'solicitado':
    case 'aprovado':
      return 'Endereço confirmado'
    case 'separado':
      return 'Recompensa separada'
    case 'enviado':
      return 'Recompensa enviada'
    case 'entregue':
      return 'Recompensa entregue'
    case 'cancelado':
      return 'Recompensa cancelada'
    default:
      return 'Recompensa'
  }
}

/** O título da atividade de um cupom, como no mockup. */
export function tituloDaAtividadeDoCupom(status: string): string {
  switch (status) {
    case 'em_analise':
      return 'Cupom em análise'
    case 'aprovado':
      return 'Cupom validado'
    case 'reprovado':
      return 'Cupom recusado'
    case 'estornado':
      return 'Cupom estornado'
    default:
      return 'Cupom'
  }
}

export const ETAPAS_DA_ENTREGA = ['Desbloqueada', 'Endereço confirmado', 'Separada', 'Enviada', 'Entregue'] as const

/** Até qual etapa (0 a 4) o brinde chegou; `cancelado` fica na última etapa vista antes dele. */
const POSICAO: Readonly<Record<string, number>> = {
  disponivel: 0,
  aguardando_endereco: 0,
  solicitado: 1,
  aprovado: 1,
  separado: 2,
  enviado: 3,
  entregue: 4,
}

/** Os estados que marcam cada etapa (a data é a do primeiro evento de algum deles). */
const MARCOS: readonly (readonly string[])[] = [
  ['disponivel', 'aguardando_endereco'],
  ['solicitado', 'aprovado'],
  ['separado'],
  ['enviado'],
  ['entregue'],
]

export interface EtapaNaTela {
  readonly rotulo: string
  readonly feita: boolean
  /** ISO do evento, quando há. */
  readonly em: string | null
}

/**
 * As 5 etapas do mockup para um brinde: `feita` até o estado atual; a data de cada uma vem dos `eventos` (a primeira
 * vez em que o brinde entrou nela). "Desbloqueada" usa a data da concessão quando o brinde já nasceu com endereço.
 */
export function etapasDaEntrega(
  status: string,
  concedidoEm: string,
  eventos: readonly { readonly status: string; readonly em: string }[],
): EtapaNaTela[] {
  const cancelado = status === 'cancelado'
  const vistos = eventos.filter((e) => e.status !== 'cancelado').map((e) => POSICAO[e.status] ?? -1)
  const ate = cancelado ? Math.max(0, ...vistos) : (POSICAO[status] ?? 0)
  return ETAPAS_DA_ENTREGA.map((rotulo, i) => {
    const marco = MARCOS[i] ?? []
    const evento = eventos.find((e) => marco.includes(e.status))
    const em = evento?.em ?? (i === 0 ? concedidoEm : null)
    return { rotulo, feita: i <= ate, em: i <= ate ? em : null }
  })
}

/**
 * A arte de cada faixa no front do colega (`img/premios/*.webp`), usada enquanto o administrador não sobe a foto do
 * brinde (`imagem_url`, bucket público). Pela faixa do regulamento (Anexo II).
 */
const ARTES: Readonly<Record<number, string>> = {
  30: '/img/premios/lista-ioios.webp',
  45: '/img/premios/lista-energito.webp',
  60: '/img/premios/lista-ioios.webp',
  75: '/img/premios/lista-mini-cooler.webp',
  90: '/img/premios/lista-ioios.webp',
  120: '/img/premios/lista-ioios.webp',
  150: '/img/premios/lista-ioios.webp',
  200: '/img/premios/lista-frasqueira.webp',
}

export function imagemDaFaixa(faixaPontos: number, imagemUrl: string | null | undefined): string | null {
  if (imagemUrl !== null && imagemUrl !== undefined && imagemUrl !== '') return imagemUrl
  return ARTES[faixaPontos] ?? null
}

export interface FotoDaFaixa {
  /** Nome do brinde (só com a lista do servidor). */
  readonly nome: string | null
  readonly imagem: string
}

/**
 * A foto do brinde de cada faixa, para o selo da faixa na cartela (08/11, decisão do responsável): a que o
 * administrador subiu ou, sem ela, a arte do colega. Sem nenhuma faixa ativa no servidor, as 8 do regulamento. Faixa
 * sem foto nem arte fica de fora (o selo continua só com a borda).
 */
export function fotosDasFaixas(
  doServidor?:
    readonly { readonly faixa_pontos: number; readonly nome: string; readonly imagem_url?: string | null }[] | null,
): ReadonlyMap<number, FotoDaFaixa> {
  const fotos = new Map<number, FotoDaFaixa>()
  if (doServidor === undefined || doServidor === null || doServidor.length === 0) {
    for (const [pontos, imagem] of Object.entries(ARTES)) fotos.set(Number(pontos), { nome: null, imagem })
    return fotos
  }
  for (const faixa of doServidor) {
    const imagem = imagemDaFaixa(faixa.faixa_pontos, faixa.imagem_url)
    if (imagem !== null) fotos.set(faixa.faixa_pontos, { nome: faixa.nome, imagem })
  }
  return fotos
}

/** Progresso (0 a 100) até a faixa, para a barra do card bloqueado ("Faltam N pontos"). */
export function progressoAteAFaixa(pontos: number, faixa: number): number {
  if (faixa <= 0) return 100
  return Math.max(0, Math.min(100, Math.round((pontos / faixa) * 100)))
}

/**
 * O e-mail **mascarado** (ex.: `a***@g***.com`) que a saída do `conta.definirEndereco` traz para a frase "Enviamos os
 * detalhes para…" (decisão do responsável: o e-mail é enviado de verdade). Enquanto o serviço não tiver o campo, ou
 * se ele não vier mascarado, `null` e a frase fica sem o endereço. Nunca mostra um e-mail aberto.
 */
export function emailDaResposta(dados: object): string | null {
  const email: unknown = Reflect.get(dados, 'email')
  // Até 3 letras do nome e asteriscos; o domínio pode vir aberto (`a***@gmail.com`, o `mascararEmail` do core) ou não.
  return typeof email === 'string' && /^[^@\s*]{0,3}\*+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null
}
