/**
 * `pnpm cli admin painel` (frente M; S-08, S08-01; CONTRATO-TELAS D1, D5–D7): os números do instantâneo de 60 s
 * (S9), para os papéis leitura e gestão. Só agregados: nenhum id de pessoa nem dado pessoal.
 */
import { parseArgs } from 'node:util'
import { painel as servicoDoPainel } from '@baly/core/painel'
import type { SaidaPainel } from '@baly/core/painel'
import type { Comando } from '../comando.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { comSessaoDaEquipe, quando } from './painelCli.ts'

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

export function textoDoPainel(d: SaidaPainel): string {
  const r = d.resgates
  const estoque =
    d.estoque_baixo.length === 0
      ? 'nenhum prêmio abaixo do limite'
      : d.estoque_baixo.map((e) => `${e.modelo} (${pct(e.pct_restante)})`).join(' · ')
  return [
    `Painel · atualizado em ${quando(d.atualizado_em)} (instantâneo de até 60 s)`,
    `Participantes: ${String(d.participantes.total)} (${String(d.participantes.hoje)} hoje)`,
    `Cupons: ${String(d.cupons.na_fila)} na fila · ${String(d.cupons.aprovados_hoje)} aprovados hoje · ` +
      `${String(d.cupons.reprovados_hoje)} reprovados hoje`,
    `Pontos emitidos: ${String(d.pontos.emitidos)}`,
    `Resgates: solicitado ${String(r.solicitado)} · aprovado ${String(r.aprovado)} · separado ${String(r.separado)} · ` +
      `enviado ${String(r.enviado)} · entregue ${String(r.entregue)} · cancelado ${String(r.cancelado)}`,
    `Estoque baixo: ${estoque}`,
    `Alertas não vistos: ${String(d.alertas_nao_vistos)}`,
  ].join('\n')
}

const painel: Comando = {
  uso: 'admin painel',
  resumo: 'Painel da gestão (D1): números do instantâneo de 60 s, só agregados (leitura e gestão)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const r = await comSessaoDaEquipe(servicoDoPainel, values.sessao, {})
    return imprimirResultado(r, values.json, textoDoPainel)
  },
}

export const comandosDoPainel = { painel }
