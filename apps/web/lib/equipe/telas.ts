import type { Tela } from '@baly/core/admin'

/**
 * Telas do menu do painel (Q6). **Quem decide quais a pessoa vê é o banco** (`equipe.eu` → `telas`, pelo papel): aqui
 * só há o endereço e o rótulo de cada uma, nunca a tabela papel → telas (guia do front §6.11). Tela que o servidor
 * mandar e o site ainda não tiver (ou não conhecer) fica fora do menu, em vez de virar link quebrado.
 */
export type RotaDoPainel = `/admin${string}`

const ROTAS: Readonly<Record<Tela, RotaDoPainel>> = {
  dashboard: '/admin',
  moderacao: '/admin/moderacao',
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
  moderacao: 'Moderação',
  resgates: 'Resgates',
  estoque: 'Estoque',
  catalogo: 'Prêmios',
  auditoria: 'Auditoria e alertas',
  usuarios: 'Equipe',
  lgpd: 'Pedidos LGPD',
  impedidos: 'CPFs impedidos',
  atendimento: 'Canal de atendimento',
}

/** As telas que este site já tem página. As outras ficam fora do menu até existirem. */
const COM_PAGINA: ReadonlySet<string> = new Set<Tela>([
  'moderacao',
  'resgates',
  'estoque',
  'catalogo',
  'impedidos',
  'atendimento',
])

export interface ItemDoMenu {
  readonly tela: Tela
  readonly rota: RotaDoPainel
  readonly rotulo: string
}

function ehTelaConhecida(tela: string): tela is Tela {
  return Object.hasOwn(ROTAS, tela) && COM_PAGINA.has(tela)
}

/** O menu na ordem que o servidor mandou, só com as telas que existem aqui. */
export function itensDoMenu(telas: readonly string[]): ItemDoMenu[] {
  return telas.filter(ehTelaConhecida).map((tela) => ({ tela, rota: ROTAS[tela], rotulo: ROTULOS_DAS_TELAS[tela] }))
}

/** A primeira tela da pessoa (a de entrada depois do TOTP), ou `null` sem nenhuma (MFA pendente, sem papel). */
export function primeiraRota(telas: readonly string[]): RotaDoPainel | null {
  return itensDoMenu(telas)[0]?.rota ?? null
}

/** A tela do caminho atual (para o `aria-current` do menu). */
export function telaDoCaminho(caminho: string, itens: readonly ItemDoMenu[]): Tela | null {
  // `/admin` (dashboard) só vale exato: todas as outras rotas começam por ele.
  const achado = itens.find(
    (item) => caminho === item.rota || (item.rota !== '/admin' && caminho.startsWith(`${item.rota}/`)),
  )
  return achado?.tela ?? null
}
