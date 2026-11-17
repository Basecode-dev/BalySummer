/**
 * `pnpm cli admin resumo` (tela "Resumo", 12/11): indicadores agregados, sem dado pessoal, com a sessão da equipe que
 * o `admin entrar` guardou. Auditor, gestão e leitura veem a visão completa; a logística, só a dela (o banco decide pelo
 * papel). O texto é curto (hoje, totais, fila e prazos; na logística, pedidos e estoque das faixas); os gráficos ficam
 * no `--json`, que traz a saída inteira do serviço.
 */
import { parseArgs } from 'node:util'
import { resumo as servicoDoResumo } from '@baly/core/painel'
import type { SaidaResumo, SaidaResumoCompleto, SaidaResumoLogistica } from '@baly/core/painel'
import type { Comando } from '../comando.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { comSessaoDaEquipe, quando } from './painelCli.ts'

const n = (valor: number) => String(valor)

function cabecalho(titulo: string, d: { atualizado_em: string; noturno_em: string | null }): string {
  const noturno = d.noturno_em === null ? 'madrugada ainda não calculada' : `madrugada em ${quando(d.noturno_em)}`
  return `${titulo} · atualizado em ${quando(d.atualizado_em)} (instantâneo de até 60 s) · ${noturno}`
}

function linhaDosPrazos(p: SaidaResumo['prazos']): string {
  return (
    `Prazos de postagem (30 dias): ${n(p.em_dia)} em dia · ${n(p.ate_7_dias)} vencem em até 7 dias · ` +
    `${n(p.ate_3_dias)} em até 3 dias · ${n(p.atrasados)} atrasados`
  )
}

function textoCompleto(d: SaidaResumoCompleto): string {
  const h = d.hoje
  const t = d.totais
  const f = d.fila
  const idades = f.por_idade.map((i) => `${i.faixa.replaceAll('_', ' ')}: ${n(i.total)}`).join(' · ')
  return [
    cabecalho('Resumo', d),
    `Hoje: ${n(h.cadastros)} cadastros · ${n(h.cupons_enviados)} cupons enviados (${n(h.cupons_aprovados)} ` +
      `aprovados, ${n(h.cupons_recusados)} recusados) · ${n(h.pontos_creditados)} pontos · ` +
      `${n(h.brindes_concedidos)} brindes concedidos`,
    `Brindes hoje: ${n(h.resgates_confirmados)} liberados · ${n(h.resgates_enviados)} enviados · ` +
      `${n(h.resgates_entregues)} entregues`,
    `Totais: ${n(t.participantes)} participantes (${n(t.participantes_com_cupom)} com cupom) · ` +
      `${n(t.cupons_enviados)} cupons (${n(t.cupons_aprovados)} aprovados, ${n(t.cupons_recusados)} recusados) · ` +
      `${n(t.pontos_creditados)} pontos · ${n(t.brindes_concedidos)} brindes (${n(t.brindes_entregues)} entregues)`,
    `Fila: ${n(f.total)} cupons` +
      (f.mais_antigo_em === null ? '' : ` · mais antigo de ${quando(f.mais_antigo_em)}`) +
      ` · ${n(f.fora_do_prazo)} acima da referência interna (mais de 10 dias úteis)`,
    `Fila por idade (dias úteis): ${idades}`,
    linhaDosPrazos(d.prazos),
  ].join('\n')
}

function textoDaLogistica(d: SaidaResumoLogistica): string {
  const h = d.hoje
  const p = d.pedidos
  const brindes =
    d.brindes_por_faixa.length === 0
      ? ['Brindes por faixa: nenhum']
      : d.brindes_por_faixa.map(
          (b) =>
            `  ${b.modelo} (${n(b.faixa_pontos)} pontos${b.ativo ? '' : ', inativa'}): ${n(b.com_logistica)} com a ` +
            `logística · estoque ${n(b.estoque_restante)} de ${n(b.estoque_total)}`,
        )
  return [
    cabecalho('Resumo da logística', d),
    `Hoje: ${n(h.resgates_confirmados)} brindes liberados · ${n(h.resgates_enviados)} enviados · ` +
      `${n(h.resgates_entregues)} entregues`,
    `Pedidos: ${n(p.em_conferencia)} em conferência · ${n(p.aprovado)} aprovados · ${n(p.separado)} separados · ` +
      `${n(p.enviado)} enviados · ${n(p.entregue)} entregues`,
    ...(d.brindes_por_faixa.length === 0 ? brindes : ['Brindes por faixa:', ...brindes]),
    linhaDosPrazos(d.prazos),
  ].join('\n')
}

export function textoDoResumo(d: SaidaResumo): string {
  return d.visao === 'logistica' ? textoDaLogistica(d) : textoCompleto(d)
}

const resumo: Comando = {
  uso: 'admin resumo',
  resumo: 'Tela "Resumo": indicadores agregados (auditor, gestão e leitura; a logística vê só a parte dela)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const r = await comSessaoDaEquipe(servicoDoResumo, values.sessao, {})
    return imprimirResultado(r, values.json, textoDoResumo)
  },
}

export const comandosDoResumo = { resumo }
