/**
 * `pnpm cli auditoria listar` e `pnpm cli alerta visto` (frente M; S-08, S08-02 e S08-03; CONTRATO-TELAS U1 a U3):
 * a auditoria em lista simples por período (gestão e leitura) e o "visto" de um alerta, por **outra** pessoa da gestão.
 * Uma linha por registro: "25/10 14:02 · Ana R. (auditor) · cupom_aprovado · C-123". Ação de participante ou de job
 * aparece como "sistema", sem nome nem CPF.
 */
import { parseArgs } from 'node:util'
import { alertaVisto, auditoriaListar } from '@baly/core/painel'
import type { ItemDaAuditoria, SaidaAlertaVisto, SaidaAuditoria } from '@baly/core/painel'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { comSessaoDaEquipe, lerDia, lerInteiroPositivo, quando } from './painelCli.ts'

export function linhaDaAuditoria(item: ItemDaAuditoria): string {
  const autor = item.autor === 'sistema' ? 'sistema' : `${item.autor.nome} (${item.autor.papel})`
  const partes = [
    `#${String(item.id)} ${quando(item.em)}`,
    autor,
    item.acao,
    ...(item.alvo === null ? [] : [item.alvo]),
  ]
  let linha = partes.join(' · ')
  if (item.alerta) {
    linha +=
      item.visto === null
        ? ' · ALERTA pendente'
        : ` · alerta visto por ${item.visto.por ?? 'alguém da gestão'} em ${quando(item.visto.em)}`
  }
  return linha
}

export function textoDaAuditoria(d: SaidaAuditoria): string {
  const linhas = d.itens.length === 0 ? ['Nenhum registro no período.'] : d.itens.map(linhaDaAuditoria)
  if (d.proximo_cursor !== null) linhas.push(`Mais: --cursor ${d.proximo_cursor}`)
  return linhas.join('\n')
}

const listar: Comando = {
  uso: 'auditoria listar [--de AAAA-MM-DD|hoje] [--ate …] [--alertas [--pendentes]] [--cursor <c>] [--limite 1-200]',
  resumo: 'Auditoria por período (U1/U2): hora, autor abreviado, ação e alvo; --alertas só os alertas à gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        de: { type: 'string' },
        ate: { type: 'string' },
        alertas: { type: 'boolean', default: false },
        pendentes: { type: 'boolean', default: false },
        cursor: { type: 'string' },
        limite: { type: 'string' },
      },
    })
    if (values.pendentes && !values.alertas) throw new ErroDeUso('--pendentes só junto com --alertas.')
    const de = lerDia(values.de, '--de')
    const ate = lerDia(values.ate, '--ate')
    const limite = lerInteiroPositivo(values.limite, '--limite')
    const entrada = {
      ...(de === undefined ? {} : { de }),
      ...(ate === undefined ? {} : { ate }),
      ...(values.alertas ? { alertas: true } : {}),
      ...(values.pendentes ? { pendentes: true } : {}),
      ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
      ...(limite === undefined ? {} : { limite }),
    }
    const r = await comSessaoDaEquipe(auditoriaListar, values.sessao, entrada)
    return imprimirResultado(r, values.json, textoDaAuditoria)
  },
}

const visto: Comando = {
  uso: 'alerta visto --id <n>',
  resumo: 'Marca um alerta como visto (U3): só gestão, e por outra pessoa, não por quem o gerou',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const id = lerInteiroPositivo(exigirOpcao(values.id, '--id'), '--id')
    const r = await comSessaoDaEquipe(alertaVisto, values.sessao, { id })
    return imprimirResultado(
      r,
      values.json,
      (d: SaidaAlertaVisto) => `Alerta #${String(d.id)} visto em ${quando(d.visto_em)}.`,
    )
  },
}

export const comandosDaAuditoria = { listar, visto }
