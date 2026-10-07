import { parseArgs } from 'node:util'
import { fase0 } from '../ataques/fase0.ts'
import { fase1 } from '../ataques/fase1.ts'
import type { Cenario, ResultadoDoCenario } from '../ataques/tipos.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'

/** Cenários do portão de cada fase (plano §8). Cada fase acrescenta os seus. */
const FASES: Readonly<Record<string, readonly Cenario[]>> = { fase0, fase1 }

export interface CenarioExecutado extends ResultadoDoCenario {
  readonly id: string
  readonly ataque: string
}

export function formatarAtaques(fase: string, executados: readonly CenarioExecutado[]): string {
  const linhas = executados.flatMap((c) => [
    `  ${c.bloqueado ? '✓ bloqueado' : '✗ PASSOU'}  ${c.ataque}`,
    `      ${c.evidencia}`,
  ])
  const passaram = executados.filter((c) => !c.bloqueado).length
  const resumo =
    passaram === 0
      ? `Todos os ${String(executados.length)} ataques foram bloqueados.`
      : `${String(passaram)} de ${String(executados.length)} ataques PASSARAM. A fase não avança assim.`
  return [`Ataques da ${fase}`, ...linhas, '', resumo].join('\n')
}

export const ataque: Comando = {
  uso: 'ataque <fase> [--json]',
  resumo: 'Roda os cenários de ataque do portão de uma fase (ex.: fase0)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false } },
    })
    const fase = positionals[0] ?? ''
    const cenarios = FASES[fase]
    if (cenarios === undefined) {
      throw new ErroDeUso(`Informe a fase. Disponíveis: ${Object.keys(FASES).join(', ')}`)
    }

    // Um cenário por vez: os de corrida abrem dezenas de sessões cada um e não podem disputar conexões entre si.
    const executados: CenarioExecutado[] = []
    for (const cenario of cenarios) {
      const resultado = await cenario.executar({ raiz, env: process.env })
      executados.push({ id: cenario.id, ataque: cenario.ataque, ...resultado })
    }
    if (values.json) escreverJson({ fase, bloqueados: executados.every((c) => c.bloqueado), cenarios: executados })
    else escrever(formatarAtaques(fase, executados))
    return executados.every((c) => c.bloqueado) ? 0 : 1
  },
}
