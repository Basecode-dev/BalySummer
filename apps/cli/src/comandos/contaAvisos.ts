/** `pnpm cli avisos <ação>` (frente A; S-01, CONTRATO-TELAS A2 e A3): o sino do participante. */
import { parseArgs } from 'node:util'
import { avisos } from '@baly/core/conta'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaCli, chamadaComSessao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'

function inteiro(valor: string | undefined, nome: string): number | undefined {
  if (valor === undefined) return undefined
  if (!/^\d{1,15}$/.test(valor)) throw new ErroDeUso(`${nome} precisa ser um número inteiro.`)
  return Number(valor)
}

type Aviso = Extract<Awaited<ReturnType<typeof avisos.listar>>, { ok: true }>['dados']['itens'][number]

/** Um aviso por linha; S-23: o aviso com cupom diz como abrir a tela dele (o "Ver mais" do sino). */
export function linhaDoAviso(a: Aviso): string {
  const verMais = a.cupom === null ? '' : ` (Ver mais: cupom ver --protocolo ${a.cupom})`
  return `${a.lida ? ' ' : '•'} #${String(a.id)} ${a.em} ${a.titulo}: ${a.texto}${verMais}`
}

const listar: Comando = {
  uso: 'avisos listar [--cursor <c>] [--limite 1-50]',
  resumo: 'Avisos do sino (A2), do mais novo para o mais antigo, por cursor',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, cursor: { type: 'string' }, limite: { type: 'string' } },
    })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const limite = inteiro(values.limite, '--limite')
    const entrada = {
      ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
      ...(limite === undefined ? {} : { limite }),
    }
    const r = await avisos.listar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `${String(d.nao_lidas)} não lidos`,
        ...d.itens.map(linhaDoAviso),
        ...(d.proximo_cursor === null ? [] : [`Mais: --cursor ${d.proximo_cursor}`]),
      ].join('\n'),
    )
  },
}

const marcarLidas: Comando = {
  uso: 'avisos marcar-lidas [--ate-id <id>]',
  resumo: 'Marca como lidos os avisos até o último visto (A3)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, 'ate-id': { type: 'string' } } })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const ateId = inteiro(values['ate-id'], '--ate-id')
    const r = await avisos.marcarLidas(amb.deps, { entrada: ateId === undefined ? {} : { ate_id: ateId }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `${String(d.marcadas)} avisos marcados como lidos.`)
  },
}

export const comandosDosAvisos = { listar, marcarLidas }
