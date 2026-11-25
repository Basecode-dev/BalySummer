/**
 * As recompensas (brindes por faixa, S-09) com as palavras do front do colega: o selo de cada estado, as 5 etapas da
 * linha do tempo ("Desbloqueada → Em conferência → Separada → Enviada → Entregue") e a arte de cada faixa quando o
 * administrador ainda não subiu a foto. Puro: serve ao servidor, ao cliente e aos testes.
 *
 * Regulamento vs3 (S-12, 17/11): o brinde é concedido automaticamente, sem confirmação do participante. `disponivel`
 * quer dizer "aguardando endereço e celular" no perfil (com os dois, ele segue sozinho para a conferência);
 * `solicitado` e `aprovado` são "Em conferência" (o mockup dizia "Endereço confirmado", do tempo em que o participante
 * confirmava); `nao_entregue` (9.11: 3 tentativas sem sucesso, sem reenvio) é o desfecho na última etapa; `cancelado`
 * vira um selo neutro "Cancelada". O brinde devolvido pelo auditor (`disponivel` com o texto do que corrigir) é
 * "Correção pedida": a pessoa pode já ter o endereço e o celular, e precisa corrigir no Perfil e salvar.
 */

export type ClasseDoStatus =
  'status--ok' | 'status--info' | 'status--neutro' | 'status--analise' | 'status--alerta' | 'status--erro'

export interface SeloDaRecompensa {
  readonly rotulo: string
  readonly classe: ClasseDoStatus
}

const AGUARDANDO: SeloDaRecompensa = { rotulo: 'Aguardando endereço e celular', classe: 'status--alerta' }
const CORRECAO_PEDIDA: SeloDaRecompensa = { rotulo: 'Correção pedida', classe: 'status--alerta' }
const EM_CONFERENCIA: SeloDaRecompensa = { rotulo: 'Em conferência', classe: 'status--info' }

const SELOS: Readonly<Record<string, SeloDaRecompensa>> = {
  disponivel: AGUARDANDO,
  aguardando_endereco: AGUARDANDO,
  solicitado: EM_CONFERENCIA,
  aprovado: EM_CONFERENCIA,
  separado: { rotulo: 'Separada', classe: 'status--info' },
  enviado: { rotulo: 'Enviada', classe: 'status--info' },
  entregue: { rotulo: 'Entregue', classe: 'status--ok' },
  nao_entregue: { rotulo: 'Não entregue', classe: 'status--erro' },
  cancelado: { rotulo: 'Cancelada', classe: 'status--neutro' },
}

/**
 * O brinde aguarda o endereço e o celular no perfil (S-12): 'disponivel' ou, no banco de antes, 'aguardando_endereco'.
 * É quando aparece o atalho para o Perfil (Recompensas, Cartela e Histórico); não há botão de confirmar.
 */
export function aguardaEnderecoECelular(status: string | null | undefined): boolean {
  return status === 'disponivel' || status === 'aguardando_endereco'
}

/**
 * Devolvido pelo auditor (auditoria_resgates): aguardando, com o texto do que corrigir. O participante corrige no
 * Perfil e salva, e o brinde volta sozinho para a conferência (a liberação apaga o texto).
 */
export function pedeCorrecao(status: string | null | undefined, correcao: string | null | undefined): boolean {
  return aguardaEnderecoECelular(status) && typeof correcao === 'string' && correcao.trim() !== ''
}

/**
 * O selo do card (Recompensas, Histórico): estado do brinde concedido; sem brinde, pela faixa. O aguardando com o texto
 * do auditor (`correcao`) é "Correção pedida".
 */
export function seloDaRecompensa(
  status: string | null,
  atingida: boolean,
  correcao: string | null = null,
): SeloDaRecompensa {
  if (pedeCorrecao(status, correcao)) return CORRECAO_PEDIDA
  if (status !== null) return SELOS[status] ?? { rotulo: status, classe: 'status--neutro' }
  return atingida ? { rotulo: 'Desbloqueada', classe: 'status--ok' } : { rotulo: 'Bloqueada', classe: 'status--neutro' }
}

/** O título da atividade recente, como no mockup ("Recompensa desbloqueada", "Recompensa enviada"…). */
export function tituloDaAtividadeDoBrinde(status: string): string {
  switch (status) {
    case 'disponivel':
    case 'aguardando_endereco':
      return 'Recompensa desbloqueada'
    case 'solicitado':
    case 'aprovado':
      return 'Recompensa em conferência'
    case 'separado':
      return 'Recompensa separada'
    case 'enviado':
      return 'Recompensa enviada'
    case 'entregue':
      return 'Recompensa entregue'
    case 'nao_entregue':
      return 'Recompensa não entregue'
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
    case 'devolvido':
      return 'Cupom devolvido para correção'
    default:
      return 'Cupom'
  }
}

export const ETAPAS_DA_ENTREGA = ['Desbloqueada', 'Em conferência', 'Separada', 'Enviada', 'Entregue'] as const

/** O desfecho do envio sem sucesso depois das 3 tentativas (regulamento 9.11): ocupa a última etapa. */
export const ETAPA_NAO_ENTREGUE = 'Não entregue'

/** Até qual etapa (0 a 4) o brinde chegou; `cancelado` fica na última etapa vista antes dele. */
const POSICAO: Readonly<Record<string, number>> = {
  disponivel: 0,
  aguardando_endereco: 0,
  solicitado: 1,
  aprovado: 1,
  separado: 2,
  enviado: 3,
  entregue: 4,
  nao_entregue: 4,
}

/** Os estados que marcam cada etapa (a data é a do primeiro evento de algum deles). */
const MARCOS: readonly (readonly string[])[] = [
  ['disponivel', 'aguardando_endereco'],
  ['solicitado', 'aprovado'],
  ['separado'],
  ['enviado'],
  ['entregue', 'nao_entregue'],
]

export interface EtapaNaTela {
  readonly rotulo: string
  readonly feita: boolean
  /** ISO do evento, quando há. */
  readonly em: string | null
}

/**
 * As 5 etapas do mockup para um brinde: `feita` até o estado atual; a data de cada uma vem dos `eventos` (a primeira
 * vez em que o brinde entrou nela). "Desbloqueada" usa a data da concessão quando o brinde já nasceu liberado. No
 * brinde não entregue (9.11), a última etapa é "Não entregue", com a data do desfecho.
 */
export function etapasDaEntrega(
  status: string,
  concedidoEm: string,
  eventos: readonly { readonly status: string; readonly em: string }[],
): EtapaNaTela[] {
  const cancelado = status === 'cancelado'
  const vistos = eventos.filter((e) => e.status !== 'cancelado').map((e) => POSICAO[e.status] ?? -1)
  const ate = cancelado ? Math.max(0, ...vistos) : (POSICAO[status] ?? 0)
  return ETAPAS_DA_ENTREGA.map((padrao, i) => {
    const rotulo = status === 'nao_entregue' && i === ETAPAS_DA_ENTREGA.length - 1 ? ETAPA_NAO_ENTREGUE : padrao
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
