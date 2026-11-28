import type { Tela } from '@baly/core/admin'

/**
 * Telas do menu do painel (Q6). **Quem decide quais a pessoa vê é o banco** (`equipe.eu` → `telas`, pelo papel): aqui
 * só há o endereço, o rótulo e o ícone de cada uma (os do front do colega, `admin.html`), nunca a tabela papel →
 * telas (guia do front §6.11). Tela que o servidor mandar e o site não conhecer fica fora do menu, em vez de virar
 * link quebrado. "CPFs impedidos" e "Canal de atendimento" não estão no mockup: entram no mesmo menu, no mesmo traço.
 */
export type RotaDoPainel = `/admin${string}`

const ROTAS: Readonly<Record<Tela, RotaDoPainel>> = {
  dashboard: '/admin',
  resumo: '/admin/resumo',
  moderacao: '/admin/moderacao',
  // S-24: a página é da etapa das telas (até ela, o link do menu leva ao "não encontrado").
  participantes: '/admin/participantes',
  conferencia: '/admin/conferencia',
  resgates: '/admin/resgates',
  estoque: '/admin/estoque',
  catalogo: '/admin/catalogo',
  auditoria: '/admin/auditoria',
  usuarios: '/admin/usuarios',
  lgpd: '/admin/lgpd',
  impedidos: '/admin/impedidos',
  atendimento: '/admin/atendimento',
}

export const ROTULOS_DAS_TELAS: Readonly<Record<Tela, string>> = {
  dashboard: 'Dashboard',
  resumo: 'Resumo',
  moderacao: 'Moderação',
  participantes: 'Participantes',
  conferencia: 'Auditar resgates',
  resgates: 'Entregas',
  estoque: 'Estoque',
  catalogo: 'Produtos e prêmios',
  auditoria: 'Auditoria e alertas',
  usuarios: 'Equipe',
  lgpd: 'Pedidos LGPD',
  impedidos: 'CPFs impedidos',
  atendimento: 'Canal de atendimento',
}

/** O ícone de cada tela (os do `admin.html`; os dois últimos, no mesmo traço). */
export const ICONES_DAS_TELAS = {
  dashboard: 'dashboard',
  resumo: 'historico',
  moderacao: 'lista',
  // S-24: provisório (o ícone que já existe para pessoas); a etapa das telas decide.
  participantes: 'perfil',
  conferencia: 'presente',
  resgates: 'caminhao',
  estoque: 'caixa',
  catalogo: 'etiqueta',
  auditoria: 'escudo',
  usuarios: 'equipe',
  lgpd: 'cadeado',
  impedidos: 'impedido',
  atendimento: 'atendimento',
} as const satisfies Readonly<Record<Tela, string>>

export interface ItemDoMenu {
  readonly tela: Tela
  readonly rota: RotaDoPainel
  readonly rotulo: string
}

function ehTelaConhecida(tela: string): tela is Tela {
  return Object.hasOwn(ROTAS, tela)
}

/** O menu na ordem que o servidor mandou, só com as telas que o site conhece. */
export function itensDoMenu(telas: readonly string[]): ItemDoMenu[] {
  return telas.filter(ehTelaConhecida).map((tela) => ({ tela, rota: ROTAS[tela], rotulo: ROTULOS_DAS_TELAS[tela] }))
}

/** A primeira tela da pessoa (a de entrada depois do TOTP), ou `null` sem nenhuma (MFA pendente, sem papel). */
export function primeiraRota(telas: readonly string[]): RotaDoPainel | null {
  return itensDoMenu(telas)[0]?.rota ?? null
}

/** O que o layout leu para os contadores (`null` = não leu: sem a tela, ou o serviço recusou). */
export interface LeiturasDoMenu {
  readonly fila: { readonly total: number } | null
  readonly painel: {
    readonly resgates: { readonly solicitado: number; readonly aprovado: number }
    readonly alertas_nao_vistos: number
  } | null
  /**
   * S-10: os pedidos LGPD pendentes e as exclusões com o acesso ainda não encerrado (de todos, não só da página), do
   * `admin lgpd listar`.
   */
  readonly lgpd: { readonly pendentes: number; readonly a_concluir: number } | null
}

/**
 * Os contadores do menu: a fila (auditor); entregas com endereço confirmado e alertas não vistos (o painel da gestão);
 * os pedidos LGPD que pedem ação da gestão (pendentes e exclusões com o acesso a encerrar), só acima de zero.
 */
export function contadoresDoMenu(l: LeiturasDoMenu): Partial<Record<Tela, number>> {
  const contadores: Partial<Record<Tela, number>> = {}
  if (l.fila !== null) contadores.moderacao = l.fila.total
  if (l.painel !== null) {
    contadores.resgates = l.painel.resgates.solicitado + l.painel.resgates.aprovado
    if (l.painel.alertas_nao_vistos > 0) contadores.auditoria = l.painel.alertas_nao_vistos
  }
  const lgpd = l.lgpd === null ? 0 : l.lgpd.pendentes + l.lgpd.a_concluir
  if (lgpd > 0) contadores.lgpd = lgpd
  return contadores
}

/** A tela do caminho atual (para o `aria-current` do menu). */
export function telaDoCaminho(caminho: string, itens: readonly ItemDoMenu[]): Tela | null {
  // `/admin` (dashboard) só vale exato: todas as outras rotas começam por ele.
  const achado = itens.find(
    (item) => caminho === item.rota || (item.rota !== '/admin' && caminho.startsWith(`${item.rota}/`)),
  )
  return achado?.tela ?? null
}
