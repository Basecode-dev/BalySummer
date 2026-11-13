import type { SaidaLgpdListar, SaidaLgpdVer } from '@baly/core/admin'
import type { MotivoDaRespostaLgpd } from '@baly/core/conta'
import { diaMes } from '@/components/app/datas'
import { preencher, rotulosDaLgpd as r } from '@/lib/mensagens'
import { dataDoPrazo } from './prazo.ts'

/**
 * O atendimento LGPD no painel da gestão (S-10, 12/11), como a tela mostra: a situação e o prazo de cada pedido, os
 * totais do topo e os textos do resultado. **Quem decide** o que cada pedido aceita e o que trava a exclusão é o
 * núcleo (`acoes` e `travas`) e o banco (as recusas, sob trava); aqui só se traduz o que eles mandaram. Nenhum dado pessoal: só
 * protocolos, datas e contagens. Puro.
 */
type PedidoDaLista = SaidaLgpdListar['itens'][number]

/** Um motivo da resposta sem atender (lista fixa do núcleo), com o texto que o titular lê no site. */
export interface MotivoDaRespostaNaTela {
  readonly codigo: MotivoDaRespostaLgpd
  readonly texto: string
}

export interface Selo {
  readonly rotulo: string
  /** Uma das classes de status do painel (`status--ok`, `status--alerta`…). */
  readonly classe: string
}

/**
 * "Pendente", "Liberado até 20/11" (acesso; o dia do `disponivel_ate` em São Paulo), "Atendido", "Atendido · acesso
 * não encerrado" (exclusão com os dados apagados e o acesso ainda aberto: `a_concluir` do núcleo, em alerta, para não
 * sumir como atendida) ou "Respondido".
 */
export function situacaoNaGestao(p: Pick<PedidoDaLista, 'tipo' | 'status' | 'disponivel_ate' | 'a_concluir'>): Selo {
  if (p.status === 'pendente') return { rotulo: r.situacao_pendente, classe: 'status--analise' }
  if (p.status === 'respondido') return { rotulo: r.situacao_respondido, classe: 'status--neutro' }
  if (p.a_concluir) return { rotulo: r.situacao_a_concluir, classe: 'status--alerta' }
  if (p.tipo === 'acesso' && p.disponivel_ate !== null) {
    return { rotulo: preencher(r.situacao_liberado, { data: diaMes(p.disponivel_ate) }), classe: 'status--ok' }
  }
  return { rotulo: r.situacao_atendido, classe: 'status--ok' }
}

/** A data do prazo e, só no pendente vencendo ou vencido (`prazo_situacao` do núcleo), o destaque. */
export function prazoNaGestao(p: Pick<PedidoDaLista, 'prazo_ate' | 'prazo_situacao'>): {
  readonly texto: string
  readonly classe: string | null
} {
  const data = dataDoPrazo(p.prazo_ate)
  if (p.prazo_situacao === 'vencido') return { texto: preencher(r.prazo_vencido, { data }), classe: 'status--erro' }
  if (p.prazo_situacao === 'vencendo') return { texto: preencher(r.prazo_vencendo, { data }), classe: 'status--alerta' }
  return { texto: data, classe: null }
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? um : preencher(varios, { n }))

/**
 * Os totais (de todos os pedidos, não só da página): zerados ficam neutros. As exclusões com o acesso a encerrar
 * (`a_concluir`) só aparecem acima de zero, em alerta.
 */
export function totaisDaLista(
  t: Pick<SaidaLgpdListar, 'pendentes' | 'vencendo' | 'vencidos' | 'a_concluir'>,
): readonly Selo[] {
  const aConcluir: readonly Selo[] =
    t.a_concluir > 0
      ? [{ rotulo: plural(t.a_concluir, r.total_a_concluir, r.total_a_concluirem), classe: 'status--alerta' }]
      : []
  return [
    {
      rotulo: plural(t.pendentes, r.total_pendente, r.total_pendentes),
      classe: t.pendentes > 0 ? 'status--analise' : 'status--neutro',
    },
    {
      rotulo: preencher(r.total_vencendo, { n: t.vencendo }),
      classe: t.vencendo > 0 ? 'status--alerta' : 'status--neutro',
    },
    {
      rotulo: plural(t.vencidos, r.total_vencido, r.total_vencidos),
      classe: t.vencidos > 0 ? 'status--erro' : 'status--neutro',
    },
    ...aConcluir,
  ]
}

/**
 * Recusas que dizem que o pedido (ou o titular) não está mais como a tela mostrou: outra pessoa da gestão atendeu ou
 * respondeu, o titular já foi excluído, apareceu uma trava (cupom na fila, brinde enviado, acesso ainda não entregue,
 * conta sinalizada ou bloqueada) ou a exclusão apagou os dados e o login ficou para depois. A ação relê o pedido e a
 * janela fecha: a página volta com o estado de agora (as travas e os botões que valem) e o erro fica no cartão.
 */
const RECUSAS_QUE_MUDAM_O_PEDIDO: ReadonlySet<string> = new Set([
  'pedido_lgpd_nao_pendente',
  'titular_excluido',
  'exclusao_conta_sinalizada',
  'exclusao_conta_bloqueada',
  'acesso_lgpd_pendente',
  'cupom_na_fila',
  'brinde_a_caminho',
  'login_nao_encerrado',
])

export function pedidoMudou(erro: string): boolean {
  return RECUSAS_QUE_MUDAM_O_PEDIDO.has(erro)
}

/**
 * O cartão "Atendimento" aparece com alguma ação do pedido (o núcleo só manda excluir sem trava) ou, sem nenhuma, com o
 * erro da última tentativa: a releitura depois de uma recusa pode tirar todos os botões, e o erro não pode sumir junto.
 */
export function mostraAtendimento(acoes: SaidaLgpdVer['acoes'], comErro: boolean): boolean {
  return acoes.liberar || acoes.excluir || acoes.responder || acoes.concluir_exclusao || comErro
}

/** O protocolo digitado é o do pedido (espaços em volta e minúsculas não contam). */
export function confirmaProtocolo(digitado: string, protocolo: string): boolean {
  return digitado.trim().toUpperCase() === protocolo
}

/**
 * O toast da exclusão: "Dados excluídos" (ou, ao repetir, "Acesso da conta encerrado") e, só quando o e-mail foi
 * tentado e não saiu (`false`), o aviso. `null`: o login já estava encerrado e nada foi tentado.
 */
export function textoDoResultadoDaExclusao(resultado: {
  readonly repetido: boolean
  readonly email_enviado: boolean | null
}): string {
  const feito = resultado.repetido ? r.ok_acesso_encerrado : r.ok_excluido
  return resultado.email_enviado === false ? `${feito} ${r.email_nao_saiu}` : feito
}

/** O toast da liberação da cópia. */
export function textoDaLiberacao(resultado: { readonly repetido: boolean; readonly disponivel_ate: string }): string {
  return resultado.repetido ? r.ok_ja_liberado : preencher(r.ok_liberado, { data: diaMes(resultado.disponivel_ate) })
}
